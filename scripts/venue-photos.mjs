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
  1803: [
    '1803nyc.com/',
    'https://static.spotapps.co/website_images/ab_websites/107675_website/order.jpg',
  ],
  matto: [
    'www.matto.com/menu',
    'https://www.matto.com/507-1/images/generated/hero-matto-espresso-1920.webp',
  ],
  duane: [
    'duaneparkpatisserie.com/',
    'https://duaneparkpatisserie.com/pub/media/magestore/bannerslider/images/g/l/glutenfree_desserts.jpg',
  ],
  monk: [
    'monkmcginnsnyc.com/',
    'https://monkmcginnsnyc.com/wp-content/uploads/2019/04/DSC_7058hdr.jpg',
  ],
  m15: [
    'm1-5.com/menu/food/',
    'https://m1-5.com/wp/wp-content/uploads/2014/10/kalbi-burger-20151019-img_6043-kalbi-burger-1280x853.jpg',
  ],
  spaniard: [
    'www.thespaniardnyc.com/menu/',
    'https://images.getbento.com/accounts/a352013afea665c4d2f7071f06436a5a/media/images/33116TheSpaniard-20230911-047-Edit-ret.jpg',
  ],
  bobo: [
    'www.bobonyc.com/menus/',
    'https://images.getbento.com/accounts/fc3a1bb5209d13f0871d8e97ecaa412b/media/images/77511Photo_Jul_11_12_38_06_PM.jpg?w=1200&fit=crop&auto=compress,format&cs=origin&h=600',
  ],
  jeffreys: [
    'www.jeffreysgrocery.com/menus/',
    'https://images.getbento.com/accounts/754065ebb71ded92579bcc019dd6afba/media/images/20706Medsker_HappyCooking_September_318.jpg?w=1200&fit=crop&auto=compress,format&cs=origin&h=600',
  ],
  joseph: [
    'www.josephleonard.com/menus/',
    'https://images.getbento.com/accounts/a760b3ac1d754a381d25ba9b01d9a1de/mediausers/custom_fields_galleries/images/WUIGVBdQMaM39pptyuQw_L2r8Ekp3SxuK4mgpwznr_039.jpg?w=1200&fit=crop&auto=compress,format&cs=origin&h=600',
  ],
  tinys: [
    'www.tinysnyc.com/menus',
    'https://lirp.cdn-website.com/07f8ab44/dms3rep/multi/opt/5339Untitled-1415-1920w.jpg',
  ],
  grey: [
    'www.thegreydog.com/menus/',
    'https://images.getbento.com/accounts/89316af9a381ceb78a2c5fa75b7b7831/media/images/42275DSC_8878.JPG',
  ],
  emmett: [
    'www.emmettsnyc.com/menus/',
    'https://images.getbento.com/accounts/1edd35df3cb3dab871fa4f1fea0fd4a6/media/images/42082IMG_4552.jpg',
  ],
  warren: [
    'thewarrennyc.com/new-york-the-warren-food-menu',
    'https://static.spotapps.co/website_images/ab_websites/17464_website_v1/reservations_left.jpg',
  ],
  oyster: [
    'www.themermaidnyc.com/mermaid-oyster-bar-menus/',
    'https://images.getbento.com/accounts/ed7339fabff5bfe766d3ed8cf0a585d2/media/images/34526ETSchindlerPhoto_MermaidOysterBar_0027.jpg?w=1200&fit=crop&auto=compress,format&cs=origin&h=600',
  ],
  boucherie: [
    'www.boucherieus.com/boucherie-west-village-menus/',
    'https://images.getbento.com/accounts/517bd9e542125bd665a34f65494870d7/media/images/21733DSC_9342.jpg',
  ],
  coucou: [
    'lecoucou.com/',
    'https://lecoucou.com/wp-content/uploads/2026/04/Le_Coucou_Concept_2-1.jpeg',
  ],
  gratin: [
    'legratinnyc.com/our-menu/dinner',
    'https://images.prismic.io/dg-legratin/aOlnLp5xUNkB11m-_LeGratin_CabillaaudAuxHaricots%2CCoruteBasquaise6_5.2.22_BillMilne..jpg?auto=format,compress&rect=0,247,2877,1510&w=2400&h=1260',
  ],
  johns: [
    'johnsofbleecker.com/-food-menu',
    'https://static.spotapps.co/website_images/ab_websites/91131_website_v1/video_poster.jpg',
  ],
  anejo: [
    'anejotribeca.com/',
    'https://anejotribeca.com/wp-content/uploads/2026/08/Octopus-3-scaled.webp',
  ],
  minetta: [
    'www.minettatavernny.com/',
    'https://www.minettatavernny.com/content/home/slideshow/km_01.jpg',
  ],
  olio: [
    'www.olioepiu.com/',
    'https://images.getbento.com/accounts/0a6e841d5b5fa9360938579affe0df28/media/images/34534102221_OlioEPiu-0789.jpg',
  ],
  nobu: [
    'www.noburestaurants.com/downtown/home',
    'https://www.noburestaurants.com/assets/Marketing-Assets/Downtown/DSC04265.jpg',
  ],
  tamarind: [
    'www.tamarindtribeca.com/our-food/',
    'https://www.tamarindtribeca.com/wp-content/uploads/2026/09/DSC04019.jpg',
  ],
}
