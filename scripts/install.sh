#!/usr/bin/env bash
# 把 TripCraft 裝成這台 Linux 的常駐服務。重跑一次就是更新。
#
#   curl -fsSL https://raw.githubusercontent.com/sychen6192/tripcraft/main/scripts/install.sh | bash
#
# 後面接  -s -- --search  會用 Docker 多跑一個 SearXNG，讓它上網查營業時間
# 後面接  -s -- --public  會讓「給別人看」的分享頁在 Tailscale 以外也打得開；app 本身還是只有你的裝置連得到
# 後面接  -s -- --remove  會停掉服務、收回網址（資料夾和裡面的行程留著）
#
# 它做的事：下載到 ~/tripcraft、建置、找這台上的模型、設成你帳號底下的 systemd 服務；
# 有 Tailscale 的話，再開一個只有你的裝置連得到的 https 網址，連進來的人會自動登入。
# 原本的 Tailscale 設定不會動，.env 你改過的也會留著，只補上缺的。
# 這台沒有夠新的 Node，會另外放一份在同一個資料夾裡，不動系統的。
# 可以先設的環境變數：LLM_BASE_URL（模型在別台機器時的網址）、TRIPCRAFT_DIR（裝在哪）、HTTPS_PORT（Tailscale 網址的埠，預設 8443）
set -euo pipefail

REPO="${TRIPCRAFT_REPO:-https://github.com/sychen6192/tripcraft}"
DIR="${TRIPCRAFT_DIR:-$HOME/tripcraft}"
UNIT="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/tripcraft.service"
SEARXNG=http://localhost:8788
ME="$(id -un)"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export npm_config_update_notifier=false

step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
note() { printf '  ! %s\n' "$*"; }
die() { printf '\n✗ %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }
# 有回應就算起來了。硬碟快滿時 /healthz 會回 503，那是另一件事，最後的 doctor 會講
up() { curl -s -m 2 "$1/healthz" >/dev/null 2>&1; }
wait_up() { for _ in $(seq "$2"); do up "$1" && return; sleep 1; done; return 1; }
get_env() { sed -n "s/^$1=//p" "$DIR/.env" 2>/dev/null | tail -1; }
set_env() { if grep -q "^$1=" "$DIR/.env"; then sed -i "s|^$1=.*|$1=$2|" "$DIR/.env"; else printf '%s=%s\n' "$1" "$2" >>"$DIR/.env"; fi; }
free_port() { node -e 'require("net").createServer().on("error", () => process.exit(1)).listen(+process.argv[1], "127.0.0.1", function () { this.close(); })' "$1"; }
# 埠被別人佔走時，/healthz 可能是別人回的，所以等一下再看我們自己有沒有倒
running() { wait_up "http://127.0.0.1:$1" 15 && sleep 2 && systemctl --user is-active --quiet tripcraft; }
docker_() { if docker info >/dev/null 2>&1; then docker "$@"; else sudo docker "$@"; fi; }
tailscale_() { tailscale "$@" 2>/dev/null || sudo tailscale "$@"; }

# Tailscale 已經開了哪些埠，每行一個：「8443 ours」是指到我們這裡的，「443 taken」是別的服務在用的
serving() {
  tailscale_ serve status --json 2>/dev/null | node -e '
    let c = {}; try { c = JSON.parse(require("fs").readFileSync(0, "utf8")) || {}; } catch {}
    const at = k => k.split(":").pop(), web = Object.entries(c.Web || {});
    const ours = web.filter(([, v]) => Object.values(v.Handlers || {}).some(h => new RegExp(":" + process.argv[1] + "/?$").test(h.Proxy || ""))).map(([k]) => at(k));
    for (const p of new Set([...Object.keys(c.TCP || {}), ...web.map(([k]) => at(k))])) console.log(p, ours.includes(p) ? "ours" : "taken");' "$1"
}
# 已經把分享頁（/t）公開在哪個埠
sharing() {
  tailscale_ serve status --json 2>/dev/null | node -e '
    let c = {}; try { c = JSON.parse(require("fs").readFileSync(0, "utf8")) || {}; } catch {}
    for (const [k, v] of Object.entries(c.Web || {})) if (((v.Handlers || {})["/t"] || {}).Proxy?.endsWith(":" + process.argv[1] + "/t") && (c.AllowFunnel || {})[k]) { console.log(k.split(":").pop()); break; }' "$1"
}
machine() { tailscale status --json 2>/dev/null | node -e 'try { console.log(JSON.parse(require("fs").readFileSync(0, "utf8")).Self.DNSName.replace(/\.$/, "")); } catch {}'; }

# 要 22.19 以上。系統的不夠新，就抓官方的放在 .node/
new_enough() { "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' 2>/dev/null; }
pick_node() {
  if new_enough node; then echo "  $(node -v)"; return; fi
  local own="$DIR/.node" dist=https://nodejs.org/dist/latest-v24.x arch line tmp
  if ! new_enough "$own/bin/node"; then
    case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) die "這台沒有夠新的 Node，也沒有 $(uname -m) 的版本可以抓。先自己裝 22.19 以上，再跑一次。" ;; esac
    echo '  這台沒有夠新的 Node，抓一份官方的（約 55 MB）'
    line="$(curl -fsSL "$dist/SHASUMS256.txt" | grep "linux-$arch.tar.gz\$")" || die '連不到 nodejs.org。先自己裝 Node 22.19 以上，再跑一次。'
    tmp="$(mktemp -d)"
    if ! { curl -fsSL "$dist/${line##* }" -o "$tmp/${line##* }" && (cd "$tmp" && sha256sum -c --quiet <<<"$line"); }; then die 'Node 沒抓完整，再跑一次。'; fi
    rm -rf "$own"; mkdir -p "$own"; tar -xzf "$tmp/${line##* }" -C "$own" --strip-components=1; rm -rf "$tmp"
  fi
  export PATH="$own/bin:$PATH"
  echo "  $(node -v)，放在 $own。自己要跑 npm 指令時，先跑 export PATH=$own/bin:\$PATH"
}

remove() {
  export PATH="$PATH:$DIR/.node/bin"
  local port p; port="$(get_env PORT || true)"; port="${port:-8787}"
  systemctl --user disable --now tripcraft 2>/dev/null || true
  rm -f "$UNIT"; systemctl --user daemon-reload
  if has tailscale; then
    for p in $(serving "$port" | sed -n 's/ ours$//p'); do tailscale_ serve --https="$p" off; done
    # 網址收回了，設定也要拿掉，不然下次裝起來會給出打不開的分享連結
    p="$(sharing "$port")"; if [ -n "$p" ]; then tailscale_ funnel --https="$p" --set-path=/t off; if [ -f "$DIR/.env" ]; then sed -i '/^SHARE_URL=/d' "$DIR/.env"; fi; fi
  fi
  if has docker && docker_ inspect tripcraft-searxng >/dev/null 2>&1; then docker_ rm -f tripcraft-searxng >/dev/null; fi
  if [ -f "$DIR/.env" ]; then sed -i "\|^SEARXNG_URL=$SEARXNG\$|d" "$DIR/.env"; fi
  echo "✓ 停掉了。資料夾和行程都還在 $DIR，不要的話自己刪。"
}

search() {
  local now; now="$(get_env SEARXNG_URL)"
  if [ -n "$(get_env TAVILY_API_KEY)" ] || { [ -n "$now" ] && [ "$now" != "$SEARXNG" ]; }; then echo '  上網查證你已經設過了，沿用'; return; fi
  if ! has docker; then note '沒有 Docker，先不裝 SearXNG，營業時間就不會上網核對'; return; fi
  echo '  正在下載 SearXNG'
  docker_ pull -q searxng/searxng:latest >/dev/null || true
  docker_ rm -f tripcraft-searxng >/dev/null 2>&1 || true
  if docker_ run -d --name tripcraft-searxng --restart unless-stopped -p "127.0.0.1:${SEARXNG##*:}:8080" \
    -e SEARXNG_SECRET="$(node -p 'require("crypto").randomBytes(32).toString("hex")')" \
    -v "$DIR/searxng/settings.yml:/etc/searxng/settings.yml:ro" searxng/searxng:latest >/dev/null && wait_up "$SEARXNG" 60
  then set_env SEARXNG_URL "$SEARXNG"; echo '  SearXNG 跑起來了，會上網核對營業時間'
  else note 'SearXNG 沒跑起來，其他照裝。看原因：docker logs tripcraft-searxng'; fi
}

again() { systemctl --user restart tripcraft; running "$1" || die '重新啟動沒成功，看紀錄：journalctl --user -u tripcraft -n 30'; }
# 只把 /t 這個路徑公開到網路上。Tailscale 規定只能用這三個埠，而且要避開 app 自己的，不然整個 app 都會公開
public() {
  local port="$1" list p had; had="$(sharing "$port")"; list="$(serving "$port")"
  if [ -z "$had" ]; then
    for p in 10000 8443 443 ''; do grep -q "^$p " <<<"$list" || break; done
    if [ -z "$p" ]; then note 'Tailscale 能公開的三個埠都有人用了，分享頁先不公開'; return; fi
    tailscale_ funnel --bg --https="$p" --set-path=/t "http://127.0.0.1:$port/t" || true; had="$(sharing "$port")"
  fi
  if [ -z "$had" ]; then note "分享頁沒有公開成功，請自己跑一次看原因：sudo tailscale funnel --bg --https=$p --set-path=/t http://127.0.0.1:$port/t"; return; fi
  p="https://$(machine)"; if [ "$had" != 443 ]; then p="$p:$had"; fi
  set_env SHARE_URL "$p"; again "$port"
  echo "  分享頁公開在 $p/t/…"
}

main() {
  local with_search='' open='' found='' port p list url='' a now
  for a in "$@"; do case "$a" in --search) with_search=1 ;; --public) open=1 ;; --remove) remove; return ;; *) die "看不懂 $a，只有 --search、--public 和 --remove" ;; esac; done

  step '檢查環境'
  [ "$(id -u)" != 0 ] || die '請用平常登入的帳號跑，不要用 root 或 sudo。'
  if ! has git || ! has curl; then die '要先有 git 和 curl。Ubuntu、Debian 跑 sudo apt install git curl'; fi
  # 沒有人登入的時候也要能跑，重開機才會自己起來
  loginctl enable-linger 2>/dev/null || sudo loginctl enable-linger "$ME" || note '設不了開機自動啟動，重開機後要登入一次它才會起來'
  for _ in 1 2 3 4 5; do systemctl --user show-environment >/dev/null 2>&1 && break; sleep 1; done
  systemctl --user show-environment >/dev/null 2>&1 || die '連不到你帳號的 systemd。直接用這個帳號登入（ssh 也可以）再跑一次，不要用 su 切過來。'
  echo "  帳號 $ME"

  step "下載到 $DIR"
  if [ -d "$DIR/.git" ]; then
    now="$(git -C "$DIR" rev-parse HEAD)"
    git -C "$DIR" pull --ff-only --quiet || die "更新不了，原因在上面。多半是 $DIR 裡有你自己的修改，先處理完再跑一次。"
    # 有新版的話，後面的步驟要照新版的腳本做
    if [ -z "${TRIPCRAFT_UPDATED:-}" ] && [ "$now" != "$(git -C "$DIR" rev-parse HEAD)" ]; then echo '  有新版，換新版的安裝腳本接著跑'; TRIPCRAFT_UPDATED=1 exec bash "$DIR/scripts/install.sh" "$@"; fi
  elif [ -e "$DIR" ]; then die "$DIR 已經有別的東西。換個地方裝：前面加 TRIPCRAFT_DIR=~/別的資料夾"
  else git clone --quiet "$REPO" "$DIR" || die '下載不了，原因在上面。'; fi
  cd "$DIR"; DIR="$PWD"; echo "  版本 $(git log -1 --format='%h %s')"

  step '準備 Node'
  pick_node

  step '安裝套件、建置'
  npm ci --include=dev --no-audit --no-fund --loglevel=error || die '套件裝不起來，原因在上面。'
  # 先做在旁邊再換過去，更新的時候網站照樣打得開
  npm run --silent build -- --outDir ../dist-next >/dev/null || die '建置失敗，原因在上面。'
  rm -rf dist && mv dist-next dist

  step '設定'
  if [ -f .env ]; then echo '  沿用原本的 .env'
  else
    cp .env.example .env
    for p in 8080 8000 11434 1234; do
      [ -z "${LLM_BASE_URL:-}" ] || break
      if [[ "$(curl -fs -m 5 "http://localhost:$p/v1/models" 2>/dev/null)" == *'"data"'* ]]; then found="http://localhost:$p/v1"; set_env LLM_BASE_URL "$found"; echo "  找到模型：$found"; break; fi
    done
    [ -n "$found${LLM_BASE_URL:-}" ] || note "這台上沒找到正在跑的模型。裝完再改 $DIR/.env 的 LLM_BASE_URL"
    for p in 8787 8789 8790 8791; do if free_port "$p"; then set_env PORT "$p"; break; fi; done
  fi
  if [ -n "${LLM_BASE_URL:-}" ]; then set_env LLM_BASE_URL "$LLM_BASE_URL"; echo "  模型用 $LLM_BASE_URL"; fi
  if [ -n "$with_search" ]; then search; fi
  port="$(get_env PORT)"; port="${port:-8787}"

  step '設成常駐服務'
  mkdir -p "${UNIT%/*}"
  cat >"$UNIT" <<UNIT
[Unit]
Description=TripCraft

[Service]
WorkingDirectory=$DIR
ExecStart="$(command -v node)" server/index.ts
Environment=NODE_ENV=production
Restart=on-failure
RestartSec=3
# 關掉前會等正在寫的行程寫完，最多兩分鐘（server/index.ts 的 WAIT），這裡要比它久
TimeoutStopSec=150

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --quiet tripcraft
  if systemctl --user is-active --quiet tripcraft; then echo '  重新啟動。有人正在請 AI 排的話，等他寫完，最多兩分鐘'; fi
  systemctl --user restart tripcraft
  if ! running "$port"; then
    journalctl --user -u tripcraft -n 15 --no-pager || true
    die "服務沒起來，原因在上面。如果是 $port 被別的程式佔用，改 $DIR/.env 的 PORT 再跑一次。"
  fi
  echo "  跑起來了：http://127.0.0.1:$port"

  if has tailscale; then
    step '開 Tailscale 網址'
    list="$(serving "$port")"; p="$(sed -n 's/ ours$//p' <<<"$list" | head -1)"
    if [ -z "$p" ]; then
      for p in "${HTTPS_PORT:-8443}" 8444 8445 8446; do grep -q "^$p " <<<"$list" || break; done
      # 輸出要留著：tailnet 沒開 HTTPS 的話，它會印一個網址等你去打開
      tailscale_ serve --bg --https="$p" "$port" || true
      list="$(serving "$port")"
    fi
    if grep -q "^$p ours" <<<"$list"; then
      url="https://$(machine)"; if [ "$p" != 443 ]; then url="$url:$p"; fi; echo "  $url"
      # 從這個網址進來的人，Tailscale 會告訴我們是誰，直接當成登入。你自己填過別的網址就不動
      now="$(get_env PUBLIC_URL)"
      if [ -z "$now$(get_env TRUST_TAILSCALE)" ]; then set_env TRUST_TAILSCALE 1; set_env PUBLIC_URL "$url"; again "$port"
      elif [ "$now" != "$url" ] && [[ "$now" == "https://$(machine)"* ]]; then set_env PUBLIC_URL "$url"; again "$port"; fi
      if [ -n "$open" ]; then public "$port"; fi
    else note "沒開成，請自己跑一次看原因：sudo tailscale serve --bg --https=$p $port"; fi
  fi

  step '檢查模型'
  npm run --silent doctor || note "有沒過的項目。改好 $DIR/.env 之後跑 systemctl --user restart tripcraft"

  printf '\n\033[1m✓ 裝好了\033[0m\n'
  if [ -n "$url" ]; then echo "  手機、筆電連上 Tailscale，打開 $url"; else echo "  在這台上打開 http://127.0.0.1:$port"; fi
  if [ -z "$(get_env MAIL_USER)" ]; then echo '  登入信  還沒設定。想讓沒有 Tailscale 的人用信箱登入，在 .env 填 MAIL_USER、MAIL_PASS'; fi
  cat <<END
  改設定  $DIR/.env，改完跑 systemctl --user restart tripcraft
  看紀錄  journalctl --user -u tripcraft -f
  管帳號  cd $DIR && npm run user
  更新    bash $DIR/scripts/install.sh
  移除    bash $DIR/scripts/install.sh --remove
END
}
main "$@"
