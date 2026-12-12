// Never infer branch pricing from a shared menu.
// A numerical key is a DOHMH permit, so branch-specific prices cannot migrate.
const menus = new Map()
const key = (name) =>
  name
    .toLowerCase()
    .replace(/\s*#\d+$/, '')
    .replace(/[^a-z0-9]/g, '')
function register(names, url, groups) {
  const sections = Object.entries(groups).map(([title, entries]) => ({
    title,
    items: entries.map((entry) => {
      const [name, price = ''] = Array.isArray(entry) ? entry : [entry]
      return { name, price, description: '' }
    }),
  }))
  const menu = {
    sections,
    shared: !/^\d{8}$/.test(names[0]),
    source: 'https://' + url,
    updatedAt: null,
    policyCheckedAt: null,
  }
  for (const name of names) menus.set(key(name), menu)
}

register(['40732665'], 'katzsdelicatessen.com/store-menu', {
  'Hot sandwiches': [
    ['Pastrami', '$30.95'],
    ['Corned beef', '$29.95'],
    ['Brisket', '$29.95'],
    ['Knoblewurst', '$27.95'],
  ],
  Soups: [
    ['Matzo ball', '$10.95'],
    ['Chicken noodle', '$10.95'],
    ['Split pea', '$10.95'],
  ],
})
register(['40364335'], 'peterluger.com/pages/brooklyn-menu', {
  Starters: ['Sizzling bacon', 'Caesar salad', 'Iceberg wedge', 'Crab cake'],
  Steaks: ['Single steak', 'Steak for two', 'Steak for three', 'Steak for four', 'Rib steak'],
  Sides: ['Creamed spinach', 'Broccoli', 'Mushrooms', 'French fries'],
})
register(['50162845'], 'keens.com/dinner/', {
  'Raw bar': [
    ['Six oysters', '$29'],
    ['Lobster salad', '$32'],
    ['Crab cocktail', '$36'],
    ['Shrimp cocktail', '$29'],
  ],
  Dinner: [
    ['Dover sole', '$72'],
    ['Arctic char', '$42'],
    ['Mutton chop', '$73'],
    ['King’s cut prime rib', '$89'],
  ],
})
register(['50108497'], 'www.dhamaka.nyc/', {
  Snacks: [
    ['Kale pakora chaat', '$18'],
    ['Chana-chhena tikki', '$18'],
  ],
  Rice: [
    ['Goat neck biryani', '$65'],
    ['Short rib pulao', '$49'],
    ['Tawa tamatar pulao', '$32'],
  ],
  Mains: [
    ['Dhungar gosht', '$49'],
    ['Makai lamb', '$56'],
    ['Murgh hari mirch korma', '$39'],
  ],
})
register(['41358592'], 'zeroottonove.com/bronx/', {
  Pizza: ['Margherita', 'Marinara', 'Napoletana', 'Capricciosa', 'Diavola', 'La Riccardo'],
  Antipasti: [
    'Grilled octopus',
    'Clam soup',
    'Mussels marinara',
    'Eggplant parmigiana',
    'Mozzarella caprese',
  ],
})
register(
  ['41397316'],
  'leestavernnyc.com/wp-content/uploads/2025/06/Lees-Tavern-Menu-without-pricing-1.pdf',
  {
    Appetizers: ['Garlic bread', 'Fried calamari', 'Scungilli', 'Stuffed artichoke hearts'],
    Pizza: ['Cheese', 'White clam', 'Red clam', 'Calamari'],
    Heroes: ['Meatball parmigiana', 'Chicken parmigiana', 'Lee’s special'],
  },
)
register(['41024211'], 'frankies457.com/pages/locations', {
  'Lunch sandwiches': [
    ['Meatball parmigiana', '$16'],
    ['Roast beef and pepperoncini', '$19'],
    ['Sausage and broccoli rabe', '$18'],
    ['Mozzarella and roast peppers', '$16'],
    ['Sicilian tuna', '$19'],
  ],
})
register(['40841272'], 'sylviasrestaurant.com/', {
  'Soul food': ['Fried chicken', 'Smothered chicken', 'Barbecue ribs'],
})
register(['50116972'], 'www.tavernakyclades.com/astoria/menu', {
  'Greek specialties': ['Fish soup', 'Moussaka'],
})

register(['Los Tacos No. 1', 'Los Tacos 1'], 'www.lostacos1.com/menus/', {
  'Tacos & tostadas': [
    ['Carne asada', '$5.95'],
    ['Pollo asado', '$5.65'],
    ['Adobada', '$5.65'],
    ['Nopal', '$5.25'],
  ],
  'Quesadillas & mulas': [
    ['Carne asada', '$7.25'],
    ['Pollo asado', '$6.95'],
    ['Adobada', '$6.95'],
    ['Nopal', '$6.55'],
  ],
})
register(["Xi'an Famous Foods"], 'www.xianfoods.com/menu', {
  Noodles: ['Cold liang pi', 'Stir-fried liang pi', 'Cumin lamb noodles', 'Stewed pork noodles'],
  Burgers: ['Stewed pork', 'Cumin lamb'],
  Dumplings: ['Spicy lamb', 'Spinach', 'Pork'],
})
register(['7th Street Burger'], '7thstreetburger.com/menu', {
  Burgers: [
    'Cheeseburger',
    'Double cheeseburger',
    'Impossible cheeseburger',
    'Double Impossible cheeseburger',
  ],
  Sides: ['Crispy fries'],
})
register(
  ['Dunkin', 'Dunkin Donuts', 'Dunkin Baskin Robbins', 'Dunkin Donuts Baskin Robbins'],
  'www.dunkindonuts.com/menu/',
  {
    Coffee: ['Hot coffee', 'Iced coffee', 'Cold brew', 'Espresso', 'Latte', 'Cappuccino'],
    Breakfast: [
      'Bacon, egg and cheese',
      'Sausage, egg and cheese',
      'Hash browns',
      'Bagel',
      'Donuts',
    ],
  },
)
register(['Starbucks', 'Starbucks Coffee', 'Starbucks Coffee Company'], 'www.starbucks.com/menu', {
  'Hot coffee': ['Caffè latte', 'Americano', 'Flat white', 'Cappuccino', 'Caffè mocha'],
  'Cold coffee': ['Cold brew', 'Iced coffee', 'Iced latte', 'Iced caramel macchiato'],
})
register(["McDonald's"], 'www.mcdonalds.com/us/en-us/full-menu.html', {
  Breakfast: ['Egg McMuffin', 'Sausage McMuffin', 'Hotcakes', 'Hash browns'],
  Burgers: ['Big Mac', 'McDouble', 'Cheeseburger', 'Quarter Pounder with cheese'],
  'Chicken & sides': ['McChicken', 'McNuggets', 'French fries'],
})
register(['Subway'], 'www.subway.com/en-us/menunutrition/menu', {
  Sandwiches: ['Turkey breast', 'Black Forest ham', 'Tuna', 'Meatball marinara', 'Veggie Delite'],
  Sides: ['Chips', 'Chocolate chip cookie'],
})
register(['Popeyes', 'Popeyes Louisiana Kitchen', 'Popeyes Chicken'], 'www.popeyes.com/menu', {
  Chicken: [
    'Classic chicken sandwich',
    'Spicy chicken sandwich',
    'Fried chicken',
    'Tenders',
    'Wings',
  ],
  Sides: ['Cajun fries', 'Biscuits', 'Red beans and rice'],
})
register(['Chipotle', 'Chipotle Mexican Grill'], 'www.chipotle.com/menu', {
  Entrées: ['Burrito', 'Burrito bowl', 'Tacos', 'Salad', 'Quesadilla'],
  Sides: ['Chips and guacamole', 'Chips and salsa', 'Queso blanco'],
})
register(['Taco Bell'], 'www.tacobell.com/food', {
  Tacos: ['Crunchy taco', 'Soft taco', 'Doritos Locos taco'],
  Favorites: ['Bean burrito', 'Crunchwrap Supreme', 'Chicken quesadilla', 'Cheesy roll up'],
})
register(['Dominos', 'Dominos Pizza'], 'www.dominos.com/en/pages/order/menu', {
  Pizza: ['Cheese', 'Pepperoni', 'Deluxe', 'ExtravaganZZa'],
  Sides: ['Garlic bread twists', 'Stuffed cheesy bread', 'Wings'],
})
register(['Burger King'], 'www.bk.com/menu', {
  Burgers: ['Whopper', 'Whopper Jr.', 'Double Whopper', 'Cheeseburger'],
  Sides: ['French fries', 'Onion rings', 'Chicken fries'],
})
register(['Wendys'], 'www.wendys.com/menu', {
  Sandwiches: ['Dave’s Single', 'Baconator', 'Spicy chicken sandwich', 'Jr. bacon cheeseburger'],
  'Sides & dessert': ['Chicken nuggets', 'French fries', 'Chocolate Frosty'],
})
register(['Shake Shack'], 'shakeshack.com/menu', {
  Burgers: ['ShackBurger', 'SmokeShack', 'Shroom Burger', 'Hamburger'],
  'Fries & shakes': ['Crinkle-cut fries', 'Cheese fries', 'Chocolate shake', 'Vanilla shake'],
})
register(['Just Salad'], 'www.justsalad.com/menu/', {
  Salads: [
    'Chicken Caesar',
    'Thai chicken crunch',
    'Buffalo chicken',
    'Tokyo supergreens',
    'Mezze crunch',
    'Crispy chicken poblano',
  ],
})
register(['Sweetgreen'], 'www.sweetgreen.com/menu', {
  Bowls: ['Harvest bowl', 'Crispy rice bowl', 'Chicken pesto parm', 'Shroomami'],
  Wraps: ['Chicken Caesar', 'Cali chicken club', 'Chicken jalapeño ranch'],
})
register(['Cava', 'Cava Grill'], 'cava.com/menu', {
  Bowls: ['Chicken and rice', 'Harissa avocado', 'Falafel crunch', 'Steak and harissa'],
  Salads: ['Greek salad', 'Greek goddess steak salad'],
})
register(['Naya', 'Naya Express'], 'www.eatnaya.com/menu/', {
  Entrées: ['Bowl', 'Roll', 'Salad'],
  Proteins: ['Chicken shawarma', 'Beef shawarma', 'Falafel'],
  Sides: ['Hummus', 'Grape leaves'],
})
register(['The Halal Guys'], 'thehalalguys.com/menu/', {
  Platters: ['Chicken', 'Beef gyro', 'Combo', 'Falafel'],
  Sandwiches: ['Chicken', 'Beef gyro', 'Falafel'],
})
register(['Chick-fil-A'], 'www.chick-fil-a.com/menu', {
  Chicken: [
    'Chicken sandwich',
    'Spicy chicken sandwich',
    'Grilled chicken sandwich',
    'Nuggets',
    'Chick-n-Strips',
  ],
  Sides: ['Waffle fries', 'Mac and cheese'],
})
register(['Wingstop'], 'www.wingstop.com/menu', {
  Chicken: ['Classic wings', 'Boneless wings', 'Tenders'],
  Sides: ['Seasoned fries', 'Veggie sticks', 'Cheese fries'],
})
register(['KFC', 'Kentucky Fried Chicken'], 'www.kfc.com/menu', {
  Chicken: ['Original Recipe chicken', 'Tenders', 'Chicken sandwich'],
  Sides: ['Biscuit', 'Mashed potatoes and gravy', 'Coleslaw'],
})
register(['Papa Johns', 'Papa Johns Pizza'], 'www.papajohns.com/menu/', {
  Pizza: ['Cheese', 'Pepperoni', 'The Works', 'Garden Fresh'],
  Sides: ['Garlic knots', 'Wings', 'Breadsticks'],
})
register(['Pizza Hut'], 'www.pizzahut.com/menu', {
  Pizza: ['Cheese', 'Pepperoni', 'Supreme', 'Meat Lover’s'],
  Sides: ['Breadsticks', 'Wings'],
})
register(['Little Caesars', 'Little Caesars Pizza'], 'littlecaesars.com/en-us/menu/', {
  Pizza: ['Classic pepperoni', 'Classic cheese', 'Deep dish'],
  Sides: ['Crazy Bread', 'Crazy Puffs', 'Caesar Wings'],
})
register(['Golden Krust', 'Golden Krust Caribbean Bakery & Grill'], 'goldenkrust.com/menu/', {
  Patties: ['Spicy beef', 'Mild beef', 'Chicken'],
  Entrées: ['Jerk chicken', 'Curried goat', 'Braised oxtail'],
})
register(['IHOP', 'International House Of Pancakes'], 'www.ihop.com/en/menu', {
  Breakfast: ['Buttermilk pancakes', 'Belgian waffle', 'French toast', 'Colorado omelette'],
  Sides: ['Hash browns', 'Bacon', 'Sausage'],
})
register(['Pret A Manger'], 'www.pret.com/en-US/our-menu', {
  Sandwiches: [
    'Ham and cheese baguette',
    'Rainbow veggie sandwich',
    'Egg salad and avocado baguette',
  ],
  Lunch: ['Chicken avocado salad', 'Moroccan lentil soup'],
})
register(['Paris Baguette'], 'parisbaguette.com/menu/', {
  Bakery: ['Croissant', 'Pain au chocolat', 'Strawberry cake'],
  Drinks: ['Coffee', 'Iced coffee', 'Latte'],
})
register(['Levain Bakery'], 'levainbakery.com/', {
  Cookies: [
    'Chocolate chip walnut',
    'Dark chocolate peanut butter chip',
    'Dark chocolate chocolate chip',
    'Oatmeal raisin',
  ],
})
register(['Van Leeuwen Ice Cream', 'Van Leeuwen'], 'vanleeuwenicecream.com/scoop-shops/', {
  'Ice cream': ['Vanilla bean', 'Chocolate', 'Pistachio', 'Honeycomb', 'Cookies and cream'],
})
register(['Carvel', 'Carvel Ice Cream'], 'www.carvel.com/menu', {
  'Soft serve': ['Chocolate', 'Vanilla', 'Twist'],
  Shakes: ['Black and white', 'Vanilla', 'Chocolate'],
})
register(['Kung Fu Tea'], 'www.kungfutea.com/menu', {
  'Milk tea': ['Kung Fu milk tea', 'Taro milk tea', 'Oolong milk tea'],
  Slush: ['Mango', 'Matcha'],
})

// Explore selections from the linked restaurant menus, by permit.
// Macao Trading Co.
register(['40908961'], 'www.macaonyc.com/menus/', {
  "Small plates": ["Mushroom & truffle croquettes", "Crispy Calamari", "Char Siu BBQ Baby Back Ribs", "Charred Octopus"],
  "Large plates": ["Pan Seared Duck Breast", "Grilled Skirt Steak", "Porterhouse for two", "Macanese Steamed Fish"],
})
// Hamburger America
register(['50143115'], 'www.hamburgeramerica.com/menus/', {
  "Sandwiches": ["Tuna Salad", "Egg Salad", "Peanut Butter & Jelly", "Grilled Cheese"],
  "Sides": ["Shoestring Fries", "Cole Slaw"],
})
// Or'esh
register(['50179748'], 'www.oresh.com/menus/', {
  "Starters": ["Crispy Potato Pastel & Golden Ossetra Caviar", "Golden Halloumi Kadayif", "Hudson Valley Chicken Liver Cigar", "Charcoal-Grilled Veal Sweetbread"],
  "From the Market": ["Charred Greens", "Little gem salad", "Charcoal-Grilled Ratatouille"],
})
// Floradora
register(['50190974'], 'www.floradoranyc.com/menu/', {
  "Pasta": ["Paccheri", "Linguini Nero", "5-Cheese Tortellini", "Lobster Arrabbiata"],
  "Mains": ["Chicken Paillard", "Veal Milanese", "Grilled Sea Bream", "Steak Frites Au Poivre"],
})
// American Bar
register(['50059464'], 'www.americanbarnyc.com/menus/', {
  "Starters": ["Hamachi Crudo", "Spinach Artichoke Dip", "Whipped Ricotta", "Coconut Shrimp"],
  "Mains": ["Grilled Salmon", "Miso Black Cod", "Chicken Paillard", "Filet Mignon 8oz"],
})
// Denino's
register(['50094566'], 'www.deninosgreenwichvillage.com/menus/', {
  "Antipasti": ["Burrata", "Mussels", "Eggplant Tower", "Arancini"],
  "Pasta": ["Ravioli", "Shrimp Casty", "Rigatoni Alla Norma", "Cacio E' Pepe"],
  "Pizza (16\")": ["1951 Original", "Vodka", "Margherita", "Special"],
})
// Burgerhead
register(['50149948'], 'www.burgerhead.com/menus/', {
  "Burgers": ["Charburger", "Double Charburger", "Impossible Charburger", "Fried Chicken Sandwich"],
  "Chardogs": ["Chardog", "Chili Cheese Chardog", "Cheese Chardog"],
})
// Hanoi House
register(['50056552'], 'www.hanoihousenyc.com/menu-hanoi-house/', {
  "Appetizers": ["Papaya & Pig Ear Salad - Goi Du Du", "Poached Shrimp Salad - Goi Tom", "Summer Rolls - Goi Cuon", "Crispy Spring Rolls - Nem Ran"],
  "Pho": ["House Special - Dac Biet", "Chicken - Pho Ga", "Vegetarian - Pho Chay"],
  "Entrees": ["Grilled Pork Noodles - Bun Cha Ha Noi", "Shaking Beef - Bo Luc Lac", "Braised Beef Banh Mi"],
})
// John's of 12th Street
register(['50064456'], 'www.johnsof12thstreet.com/menus/', {
  "Cold Appetizers": ["Avocado Bruschetta", "Roasted Peppers & Anchovies", "Mozzarella, Basil & Tomatoes", "Roasted Peppers & Mozzarella"],
  "Hot Appetizers": ["Stuffed Mushrooms", "Fried Calamari", "Baked Clams Arreganata", "Grilled Portobello Mushroom"],
})
// Capitaine
register(['50187570'], 'www.capitainenyc.com/menu/', {
  "Petites": ["Sourdough Bread", "Capitaine Salad", "Crab Cake", "Uni & Celery Root"],
  "Grandes": ["Burger & Fries", "Lobster Roll", "Steak Frites", "Tilefish"],
})
// Don Angie
register(['50069883'], 'www.donangie.com/menus/', {
  "Appetizers": ["Amberjack Crudo", "Tonnato Vitello", "Chrysanthemum Salad", "Pineapple & Coppa"],
  "Pasta": ["Buffalo Milk Caramelle", "Stracchino Gnocchi", "Sorpresine & Smoked Mussels", "Sourdough Pasta Cacciatore"],
  "Mains": ["Orata alla Griglia", "Chicken Scarpariello", "Veal \"da Pepi\"", "Shell Steak al Limone"],
})
// L'Artusi
register(['41378319'], 'www.lartusi.com/menu/', {
  "Antipasti": ["Roasted beets", "Stracciatella crostone", "Kale salad", "Roasted Mushrooms"],
  "Pasta": ["Tagliatelle", "Bucatini", "Spaghetti", "Garganelli"],
})
// San Sabino
register(['50146754'], 'www.sansabinonyc.com/menus/', {
  "Apps": ["Cheesy Frittelle", "East Coast Oysters", "Crab & Mortadella Dip", "Spicy Tuna"],
  "Pasta": ["Pasta Alle Vongole", "Lobster Triangoli", "Manicottini Della Casa", "Ricotta Gnudi"],
  "Mains": ["Swordfish Melt", "Neapolitan Lobster Roll", "Grilled Trout Piccata", "Belmont Chicken Savoy"],
})
// Bar Tizio
register(['50167169'], 'www.bartizio.com/menus/', {
  "Food Menu": ["Heather's Baguette", "Olives", "Macadamia Nuts", "Arancini", "Meatballs", "Di Mare Fritt", "Wing-ettes"],
})
// Cafe Charmant
register(['50190026'], 'www.cafecharmantnyc.com/menus/', {
  "Starters": ["Leeks and Stracciatella", "Crispy Shrimp Polynesian", "Smoked Eggplant", "Moules gratin"],
  "Entrées": ["Iberico milanese", "Chicken Paillard", "Whole branzino", "Crispy fish sandwich"],
})
// Cafe Cluny
register(['41204508'], 'www.cafecluny.com/menus/', {
  "Appetizers": ["French Onion Soup", "Chicken Dumplings Buffalo Style", "Salmon Tartare", "Jumbo Shrimp Cocktail"],
  "Salads": ["Mixed Green Salad", "Country Frisée Salad", "Baby Kale Caesar Salad", "Vegetarian Niçoise Salad"],
})
// The Donut Pub
register(['40365525'], 'www.donutpub.com/west-village-menus/', {
  "Donuts": ["Vegan Donuts", "Gluten free donuts", "Donut Bites", "Donut Cake", "Letter Donuts", "Custom Donuts"],
})
// Bathtub Gin
register(['41618158'], 'www.bathtubginnyc.com/menu-nyc/', {
  "Food": ["Oysters", "Endive mushroom cups", "Bathtub burrata", "Swiss chard & feta pies", "Sausage rolls", "Chicken sliders", "Short rib burger"],
})
// Los Mariscos
register(['50055122'], 'www.losmariscos1.com/menu/', {
  "Tacos": ["Fish Taco", "Shrimp Taco", "Enchilado Taco"],
  "Ceviche": ["Fish Ceviche", "Shrimp Ceviche", "Especial Ceviche"],
})
// Portale
register(['50098972'], 'www.portalerestaurant.com/menus/', {
  "Small bites": ["Marcona almonds", "Castelvetrano olives", "Cocktail di gamberetti", "Patate fritti", "Cacio e pepe fritti", "Croquettes", "Calamari"],
})
// La Devozione
register(['50117118'], 'www.ladevozionenyc.com/menus/', {
  "Starters": ["Insalata d’autunno", "Polpette al sugo", "Frittata napoletana", "Lollipop Di Macaroni"],
  "Seasonal Pasta": ["Orecchiette con salsiccia e broccoli rapa", "Orzo alla milanese e osso buco", "Mezze maniche al ragù di cinghiale e crema di zucca", "Pappardelle ai funghi porcini"],
})
// Markette
register(['50169946'], 'www.marketterestaurant.com/menus/', {
  "Appetizers": ["Bibb Salad", "Salt Cod Fritters", "Tuna Crudo"],
  "Mains": ["Fried Okra Curry", "Pan-Seared Dorade", "Peri Peri Chicken", "Lamb & Rice"],
})
// Delmonico's
register(['50137565'], 'www.theoriginaldelmonicos.com/menus/', {
  "Appetizers & salads": ["Kumamoto Oysters", "Chilled Jumbo Prawns", "Yellowtail Crudo", "Maine Crab Cake"],
  "Entrees": ["Caviar Pasta", "Risotto", "Faroe Island Salmon", "Chicken a la Keene"],
})
// Mad Dog & Beans
register(['41307738'], 'www.maddogandbeans.com/financial-district-menu/', {
  "Aperitivos": ["Chips & Salsa", "Salsa Sampler & Chips", "Nachos", "Queso Dip & Chips"],
  "Tacos": ["De Pollo", "De Carne", "De Camarón", "Al Pastor (Pork)"],
})
// The Fulton
register(['50090712'], 'www.thefulton.nyc/menus/', {
  "Appetizers": ["Burrata", "The Fulton Caesar Salad*", "Beet Greek Salad", "Kale Salad"],
  "Mains": ["Celeriac Francese", "Roasted Scottish Cod", "Roasted Faroe Island Salmon", "Roasted Tuscan Branzino"],
})
// Temple Court
register(['50053729'], 'www.templecourtnyc.com/menus-temple-court-mdr/', {
  "First Course": ["Ossetra Caviar", "Market Lettuces", "Braised Leeks", "Citrus Cured Snapper Crudo"],
  "Entrées": ["Tomato Tarte Tatin", "Black Cod", "Swordfish", "Roasted Chicken"],
})
// Blue Park Kitchen
register(['50080834'], 'www.blueparkkitchen.com/menu/', {
  "Seasonal & Signature": ["Roasted Chicken Breast & Za'atar Cauliflower (GF)", "Turkey Meatballs & Lemon Ricotta", "Organic Soft Boiled Egg & Spicy Alfy Oil (GF)", "Salmon & Charred Broccoli", "Turkey Meatballs & Apple Miso Vinaigrette", "Braised Beef and Maple Roasted Carrots", "Baked Falafel & White Bean Hummus (GF)"],
})
// La Marchande
register(['50120168'], 'www.lamarchandenyc.com/menus/', {
  "Appetizers": ["Baby Beet Salad (v)", "Yellowfin Tuna Tartare*", "Heirloom Potato & Garleek Soup", "Beef Tartare*"],
  "Pasta": ["French Onion Dumplings (v)", "Jonah Crab Tagliatelle", "Gnocchi Parisienne (v)", "Spicy Pork Rigatoni"],
})
// Good Thanks
register(['50128843'], 'www.goodthanksnyc.com/williamsburg-menus/', {
  "Brunch": ["Banana Bread", "Eggs and Labne", "Chickpea Curry Scramble", "Two Eggs on Toast", "Whitefish Toast"],
})

export function nycMenu(place) {
  if (!place.id?.startsWith('nyc-')) return
  return menus.get(place.id.slice(4)) || menus.get(key(place.name))
}
