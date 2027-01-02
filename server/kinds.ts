// 店家資料（Overture Maps）的分類換成旅客用得到的幾種。分類是他們的，常常有點歪：牛肉麵會被放進拉麵，所以只拿來找，不當成招牌菜。

/** 排行程會用到的幾種 */
export const KINDS = ['吃的', '咖啡甜點', '酒吧', '景點', '買東西', '住宿'] as const;
export type Kind = (typeof KINDS)[number];
const [EAT, SWEET, BAR, SEE, BUY, SLEEP] = KINDS;

/** 大分類是哪一種，和說不出更細的時候叫什麼 */
const BASIC: Record<string, [Kind, string]> = {
  restaurant: [EAT, '餐廳'], casual_eatery: [EAT, '小吃'], food_truck_stand: [EAT, '小吃攤'], fast_food_restaurant: [EAT, '速食'], food_and_drink: [EAT, '餐飲'], food_court: [EAT, '美食街'], diner: [EAT, '小館'],
  coffee_shop: [SWEET, '咖啡店'], cafe: [SWEET, '咖啡店'], non_alcoholic_beverage_venue: [SWEET, '飲料'], smoothie_juice_bar: [SWEET, '果汁'],
  bar: [BAR, '酒吧'], lounge: [BAR, '酒吧'], brewery: [BAR, '啤酒廠'], alcoholic_beverage_venue: [BAR, '酒吧'], nightlife_venue: [BAR, '夜店'], winery: [BAR, '酒莊'],
  historic_site: [SEE, '景點'], museum: [SEE, '博物館'], park: [SEE, '公園'], buddhist_place_of_worship: [SEE, '寺廟'], religious_organization: [SEE, '廟、教會'], place_of_worship: [SEE, '廟、教會'], christian_place_of_worship: [SEE, '教堂'], religious_landmark: [SEE, '廟、神社'],
  art_gallery: [SEE, '藝廊'], arts_and_entertainment: [SEE, '藝文空間'], cultural_center: [SEE, '文化中心'], monument: [SEE, '紀念碑'], sculpture_statue: [SEE, '雕像'], street_art: [SEE, '街頭藝術'], public_plaza: [SEE, '廣場'], bridge: [SEE, '橋'], beach: [SEE, '海灘'], mountain: [SEE, '山'], lake: [SEE, '湖'], river: [SEE, '河'], geographic_entities: [SEE, '自然景點'],
  aquarium: [SEE, '水族館'], zoo: [SEE, '動物園'], amusement_park: [SEE, '遊樂園'], botanical_garden: [SEE, '植物園'], garden: [SEE, '花園'], farm: [SEE, '農場'], theatre_venue: [SEE, '劇場'], waterfall: [SEE, '瀑布'], hot_spring: [SEE, '溫泉'], viewpoint: [SEE, '觀景點'], castle: [SEE, '城'], tourist_attraction: [SEE, '景點'],
  market: [BUY, '市場'], farmers_market: [BUY, '市場'], shopping_mall: [BUY, '購物中心'], department_store: [BUY, '百貨'], flowers_and_gifts_store: [BUY, '禮品'], books_music_and_video_store: [BUY, '書店、唱片'], arts_crafts_and_hobby_store: [BUY, '手作材料'], food_and_beverage_store: [BUY, '食品'], second_hand_store: [BUY, '二手店'], shopping: [BUY, '商店'], specialty_store: [BUY, '專賣店'],
  hotel: [SLEEP, '飯店'], lodging: [SLEEP, '住宿'], bed_and_breakfast: [SLEEP, '民宿'], private_lodging: [SLEEP, '民宿'], inn: [SLEEP, '旅館'], resort: [SLEEP, '度假村'], hostel: [SLEEP, '青年旅館'], motel: [SLEEP, '汽車旅館'], campground: [SLEEP, '營地'],
};
/** 細分類叫什麼。有寫種類的，就不照大分類：麵包店在他們那邊算小吃 */
const FINE: Record<string, string | [Kind, string]> = {
  taiwanese_restaurant: '台灣小吃', chinese_restaurant: '中式', japanese_restaurant: '日式', breakfast_and_brunch_restaurant: '早午餐', delicatessen: '熟食小吃', ramen_restaurant: '麵', vegetarian_restaurant: '素食', vegan_restaurant: '素食', italian_restaurant: '義式', asian_restaurant: '亞洲菜', seafood_restaurant: '海鮮', chicken_restaurant: '雞肉料理', barbecue_restaurant: '燒烤', korean_restaurant: '韓式', sushi_restaurant: '壽司', thai_restaurant: '泰式', american_restaurant: '美式', buffet_restaurant: '自助餐', steakhouse: '牛排', fondue_restaurant: '火鍋', hot_pot_restaurant: '火鍋',
  burger_restaurant: '漢堡', pizza_restaurant: '披薩', soup_restaurant: '湯品', vietnamese_restaurant: '越式', sandwich_shop: '三明治', dim_sum_restaurant: '港點', french_restaurant: '法式', indian_restaurant: '印度菜', hong_kong_style_cafe: '港式茶餐廳', dumpling_restaurant: '餃子', mexican_restaurant: '墨西哥菜', spanish_restaurant: '西班牙菜', turkish_restaurant: '土耳其菜', european_restaurant: '歐式', theme_restaurant: '主題餐廳', bistro: '小酒館', gastropub: '餐酒館', bar_and_grill_restaurant: '燒烤', sichuan_restaurant: '川菜', health_food_restaurant: '健康餐', cafeteria: '食堂', noodle_restaurant: '麵', izakaya_restaurant: '居酒屋',
  bakery: [SWEET, '麵包糕餅'], dessert_shop: [SWEET, '甜點'], ice_cream_shop: [SWEET, '冰品'], shaved_ice_shop: [SWEET, '刨冰'], gelato_shop: [SWEET, '義式冰淇淋'], donut_shop: [SWEET, '甜甜圈'], cupcake_shop: [SWEET, '甜點'], pancake_house: [SWEET, '鬆餅'], tea_room: [SWEET, '茶'], bubble_tea_shop: [SWEET, '手搖飲'], candy_store: [SWEET, '糖果'], chocolatier: [SWEET, '巧克力'],
  sake_bar: '居酒屋', cocktail_bar: '調酒', wine_bar: '葡萄酒吧', beer_bar: '啤酒吧', pub: '酒館', whiskey_bar: '威士忌酒吧', speakeasy: '調酒', grocery_store: [BUY, '超市'], liquor_store: [BUY, '酒類專賣'],
  art_museum: '美術館', modern_art_museum: '美術館', contemporary_art_museum: '美術館', history_museum: '歷史博物館', science_museum: '科學館', childrens_museum: '兒童博物館', shrine: '神社', palace: '宮殿', water_park: '水上樂園', bookstore: '書店', gift_shop: '伴手禮', souvenir_shop: '伴手禮',
};
/** 不列給人挑，可是名字對得上就知道真的有這個地方：車站、大學、電影院、買衣服的 */
const ALSO = new Set(['train_station', 'airport', 'air_transport_facility_or_service', 'public_transit_facility_or_service', 'travel_and_transportation', 'college_university', 'campus_building', 'library', 'stadium_arena', 'movie_theater', 'music_venue', 'arcade', 'gaming_venue', 'event_venue', 'event_or_party_service', 'community_center', 'wellness_service', 'swimming_pool', 'golf_course', 'dance_club', 'comedy_club', 'casino', 'fairgrounds', 'playground', 'sports_and_recreation', 'sport_or_recreation_club', 'recreational_equipment_rental', 'rental_service', 'food_service', 'fashion_and_apparel_store', 'personal_care_and_beauty_store', 'sporting_goods_store', 'toys_and_games_store', 'discount_store', 'electronics_store', 'superstore', 'convenience_store', 'environmental_or_ecological_service', 'memorial', 'cemetery', 'embassy', 'social_or_community_service', 'civic_organization', 'community_and_government', 'government_office']);

/** 這一筆要不要留、算哪一種、叫什麼。種類是空的就只拿來對名字；回 null 是用不到的（牙醫、房仲、補習班） */
export function kindOf(basic: string | null, fine: string | null, name: string): { kind: Kind | ''; what: string } | null {
  const f = fine ? FINE[fine] : undefined, b = basic ? BASIC[basic] : undefined, [kind, what] = Array.isArray(f) ? f : b ? [b[0], f ?? b[1]] : ['' as const, ''];
  if (!kind) return !basic || ALSO.has(basic) ? { kind: '', what: '' } : null;
  return { kind, what: (kind === EAT || kind === SWEET) && /素食|蔬食|素坊|純素|全素|ヴィーガン|ベジタリアン|vegan|vegetarian/i.test(name) ? '素食' : what };
}
