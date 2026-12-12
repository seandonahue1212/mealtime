// Price-free selections use the brand's public menu. Never infer branch pricing.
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

export function nycMenu(place) {
  if (!place.id?.startsWith('nyc-')) return
  return menus.get(place.id.slice(4)) || menus.get(key(place.name))
}
