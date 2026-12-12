// Official restaurant pages and reviewed image candidates from String Web Access.
// Keep originals at source. The deploy only contains small, optimized previews.
const bento = (account, file) =>
  'https://images.getbento.com/accounts/' + account + '/media/images/' + file
const square = (file) => 'https://images.squarespace-cdn.com/content/v1/' + file
export const sources = {
  odeon: [
    'www.theodeonrestaurant.com/',
    bento('c56d5aadfcedc97890b8152624add26b', '51769IMG_5432.jpeg'),
  ],
  gran: [
    'www.granmorsi.com/',
    square(
      '5421eb67e4b07a5081abb401/1750699713260-KSH354XGS0JKTMQOE6NU/LowRes-4.24.25+Gran+Morsi-00617.jpg',
    ),
  ],
  pep: [
    'www.pepolino.com/',
    'https://cdn.prod.website-files.com/603f2aca72350556c2ca1b04/60a31bb4b7e897041a798b33_PepolinoRestaurant_-491.jpg',
  ],
  white: [
    'onewhitestreetnyc.com/',
    square('6857ed0d8b92934516a13f85/bf160b9c-0ec7-4ca1-8786-c77fa4c5b2f1/JDO06728.jpeg'),
  ],
  bubby: [
    'www.bubbys.com/',
    'https://images.getbento.com/accounts/8396c06bfa6a22a6dba538edd1d909f8/mediausers/custom_fields_galleries/images/OMS8MFvToWEt6ZpWp04w_MKP_8869.jpg',
  ],
  dante: [
    'www.dante-nyc.com/',
    bento('e8eee6aef7c2e8242e267a82a199ac35', '37253OLD_FASHIONED_WHISKEY_COCKTAIL.jpg'),
  ],
  french: [
    'www.frenchettenyc.com/',
    bento('f23fb9e2c830c13b7fe4fcee4ce8f64f', '62838Ette_wine__Frites.jpg'),
  ],
  lafayette: [
    'www.lafayetteny.com/',
    bento('229072ec86f44588c6e94cd077743323', '48396AG1328_RWLafayette_Final5_1.jpg'),
  ],
  locanda: [
    'www.locandaverdenyc.com/',
    bento('f87dbf1ed138d3502a95a95cd9adc5a3', '74605Tortelli_di_Zucca_Quentin_Bacon.jpg'),
  ],
  tyger: [
    'www.thetygernyc.com/',
    bento('5f7652158b0f8041c0dc3fe23309a7b1', '544Tyger_food_indoors-37-.jpg'),
  ],
  tuxedo: [
    'www.chinesetuxedo.com/',
    bento('3d0c44f25b3906be3df850597b3f6a22', '69077Group_shot-26-.jpg'),
  ],
  pastis: [
    'www.pastisnyc.com/',
    'https://pastisnyc.com/wp-content/uploads/2026/05/Pastis___NYC_Hero_Image_Desktop.jpg',
  ],
  lure: [
    'www.lurefishbar.com/',
    square('686c04b65c7a953015b97f02/1764116023774-BYWFQ7E117QNGNXKKFUE/8776558280IMG_0594.jpg'),
  ],
  mermaid: [
    'www.themermaidnyc.com/',
    bento(
      'ed7339fabff5bfe766d3ed8cf0a585d2',
      '35658255941928_1467202203664513_7201512704206452203_n.jpg',
    ),
  ],
  freda: [
    'www.jackswifefreda.com/',
    'https://jackswifefreda.com/wp-content/uploads/2025/11/JWF_web_slideshow_202511-1.jpg',
  ],
  balthazar: [
    'www.balthazarny.com/',
    'https://balthazarny.com/wp-content/uploads/2013/09/01_BALTHAZAR-EATER-SCENES-Daniel-Krieger-1010_CROP1.jpg',
  ],
  russ: ['www.russanddaughters.com/', 'https://russanddaughters.com/assets/images/image.jpg'],
  gramercy: [
    'www.gramercytavern.com/',
    bento('c96fa153fcd99197529b15a71ab913e4', '728772025-01-14-USHG-ReadMcKendree-0254_V2.jpg') +
      '?w=1200',
  ],
  rosemary: [
    'www.rosemarysnyc.com/',
    'https://www.rosemarysnyc.com/wp-content/uploads/2026/10/hero-mobile.jpg',
  ],
  ale: [
    'www.mcsorleysoldalehouse.nyc/',
    'https://mcsorleysoldalehouse.nyc/wp-content/uploads/2023/12/bar-looking-door_BRT5377-1140x761.webp',
  ],
}
