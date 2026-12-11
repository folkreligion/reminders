#!/usr/bin/env python3
"""Grocery aisles and the words that put an item in each, for the website
(src/lib/aisles-data.ts) and the iPhone app (ios/Reminders/Model/Aisles.swift).
Run: python3 scripts/aisles.py"""
import json, pathlib

AISLES = [
  ("produce", "Produce", "🥬", """apple apples avocado banana berries blueberries strawberries raspberries blackberries grapes lemon lime orange
   oranges clementine mandarin grapefruit peach pear plum cherries mango pineapple melon watermelon cantaloupe kiwi pomegranate
   lettuce romaine spinach kale arugula cabbage broccoli cauliflower carrot carrots celery cucumber zucchini squash pumpkin
   tomato tomatoes potato potatoes sweet potato yam onion onions shallot garlic ginger pepper peppers bell pepper jalapeno
   mushroom mushrooms corn peas green beans asparagus eggplant radish beet beets leek scallion scallions green onion
   cilantro parsley basil mint dill rosemary thyme herbs salad mix sprouts brussels sprouts artichoke fennel okra
   fruit vegetables veggies produce dates figs coconut"""),
  ("bakery", "Bakery", "🥖", """bread baguette bagel bagels buns rolls croissant croissants muffin muffins tortilla tortillas pita naan
   sourdough brioche english muffins cake donut donuts pastry pie hamburger buns hot dog buns wraps"""),
  ("deli", "Deli", "🥪", """deli sliced turkey ham salami prosciutto pastrami roast beef hummus rotisserie chicken olives pesto"""),
  ("meat", "Meat & Seafood", "🥩", """chicken beef steak ground beef ground turkey pork chops bacon sausage sausages hot dogs lamb
   ribs brisket meatballs chicken breast chicken thighs wings fish salmon tuna steak shrimp cod tilapia crab lobster
   scallops seafood meat turkey"""),
  ("dairy", "Dairy & Eggs", "🥛", """milk eggs egg butter cheese cheddar mozzarella parmesan feta brie cream cheese cottage cheese
   yogurt yoghurt greek yogurt sour cream cream half and half heavy cream whipping cream creamer oat milk almond milk
   soy milk kefir ghee"""),
  ("frozen", "Frozen", "🧊", """frozen ice cream ice pizza frozen pizza waffles frozen vegetables frozen fruit popsicles
   tater tots fries french fries frozen peas dumplings ice pops sorbet gelato"""),
  ("breakfast", "Breakfast & Cereal", "🥣", """cereal oatmeal oats granola pancake mix syrup maple syrup honey jam jelly
   peanut butter nutella pop tarts"""),
  ("pantry", "Pasta, Rice & Canned", "🥫", """pasta spaghetti penne macaroni noodles ramen rice quinoa couscous lentils beans black beans
   chickpeas canned tomatoes tomato sauce pasta sauce marinara soup broth stock canned tuna tuna can canned corn
   tomato paste coconut milk mac and cheese"""),
  ("baking", "Baking", "🧁", """flour sugar brown sugar powdered sugar baking soda baking powder yeast vanilla chocolate chips
   cocoa cornstarch sprinkles cake mix brownie mix frosting"""),
  ("spices", "Spices & Condiments", "🧂", """salt pepper black pepper spices cinnamon paprika cumin oregano chili powder garlic powder
   ketchup mustard mayo mayonnaise relish hot sauce sriracha soy sauce vinegar olive oil oil vegetable oil
   salad dressing dressing bbq sauce barbecue sauce salsa worcestershire"""),
  ("snacks", "Snacks", "🍿", """chips crackers pretzels popcorn nuts almonds peanuts cashews trail mix cookies candy chocolate
   granola bars protein bars fruit snacks dip"""),
  ("drinks", "Drinks", "🥤", """water sparkling water seltzer soda coke pepsi sprite juice orange juice apple juice lemonade
   coffee tea kombucha beer wine sports drink gatorade energy drink la croix"""),
  ("household", "Household", "🧻", """paper towels toilet paper tissues napkins trash bags garbage bags foil aluminum foil
   plastic wrap ziploc bags sandwich bags dish soap dishwasher detergent laundry detergent detergent fabric softener
   dryer sheets sponges bleach cleaner wipes batteries light bulbs"""),
  ("personal", "Personal Care", "🧴", """shampoo conditioner soap body wash toothpaste toothbrush floss mouthwash deodorant razor
   razors shaving cream lotion sunscreen tampons pads cotton balls q-tips vitamins medicine ibuprofen tylenol advil
   band-aids bandaids"""),
  ("baby", "Baby", "🍼", """diapers baby wipes formula baby food"""),
  ("pets", "Pets", "🐾", """dog food cat food cat litter litter pet food treats dog treats cat treats"""),
]

def words(block):
    # Multi-word phrases are joined in the source by being listed together; split on runs of 2+ spaces or newlines
    import re
    out = []
    for line in block.split("\n"):
        out += [w for w in line.strip().split(" ") if w]
    return out

# Phrases: anything listed as two words that are both in the list consecutively is ambiguous, so phrases are spelled explicitly here.
PHRASES = {
  "produce": ["sweet potato", "bell pepper", "green beans", "green onion", "salad mix", "brussels sprouts"],
  "bakery": ["english muffins", "hamburger buns", "hot dog buns"],
  "deli": ["sliced turkey", "roast beef", "rotisserie chicken"],
  "meat": ["ground beef", "ground turkey", "pork chops", "hot dogs", "chicken breast", "chicken thighs", "tuna steak"],
  "dairy": ["cream cheese", "cottage cheese", "greek yogurt", "sour cream", "half and half", "heavy cream", "whipping cream", "oat milk", "almond milk", "soy milk"],
  "frozen": ["frozen pizza", "frozen vegetables", "frozen fruit", "tater tots", "french fries", "frozen peas", "ice cream", "ice pops"],
  "breakfast": ["pancake mix", "maple syrup", "peanut butter", "pop tarts"],
  "pantry": ["black beans", "canned tomatoes", "tomato sauce", "pasta sauce", "canned tuna", "canned corn", "tomato paste", "coconut milk", "mac and cheese"],
  "baking": ["brown sugar", "powdered sugar", "baking soda", "baking powder", "chocolate chips", "cake mix", "brownie mix"],
  "spices": ["black pepper", "chili powder", "garlic powder", "hot sauce", "soy sauce", "olive oil", "vegetable oil", "salad dressing", "bbq sauce", "barbecue sauce"],
  "snacks": ["trail mix", "granola bars", "protein bars", "fruit snacks"],
  "drinks": ["sparkling water", "orange juice", "apple juice", "sports drink", "energy drink", "la croix"],
  "household": ["paper towels", "toilet paper", "trash bags", "garbage bags", "aluminum foil", "plastic wrap", "ziploc bags", "sandwich bags", "dish soap", "dishwasher detergent", "laundry detergent", "fabric softener", "dryer sheets", "light bulbs"],
  "personal": ["body wash", "shaving cream", "cotton balls"],
  "baby": ["baby wipes", "baby food"],
  "pets": ["dog food", "cat food", "cat litter", "pet food", "dog treats", "cat treats"],
}

data = []
for key, name, icon, block in AISLES:
    import re
    phrases = PHRASES.get(key, [])
    # Phrases are listed in the block as words in a row; take them out so
    # "chocolate chips" doesn't also add "chips" to Baking.
    for p in sorted(phrases, key=len, reverse=True):
        block = re.sub(r"(?<![a-z])" + re.escape(p) + r"(?![a-z])", " ", block)
    terms = sorted(set(words(block)) | set(phrases), key=lambda t: (-len(t), t))
    data.append({"key": key, "name": name, "icon": icon, "terms": terms})

root = pathlib.Path(__file__).resolve().parent.parent
ts = "// Generated by scripts/aisles.py. Do not edit by hand.\n"
ts += "export const AISLE_DATA: { key: string; name: string; icon: string; terms: string[] }[] = " + json.dumps(data, ensure_ascii=False, indent=0) + ";\n"
(root / "src/lib/aisles-data.ts").write_text(ts)

sw = "// Generated by scripts/aisles.py. Do not edit by hand.\n\nextension Aisles {\n    static let data: [(key: String, name: String, icon: String, terms: [String])] = [\n"
for a in data:
    sw += "        (" + json.dumps(a["key"]) + ", " + json.dumps(a["name"], ensure_ascii=False) + ", " + json.dumps(a["icon"], ensure_ascii=False) + ", [" + ", ".join(json.dumps(t) for t in a["terms"]) + "]),\n"
sw += "    ]\n}\n"
(root / "ios/Reminders/Model/AislesData.swift").write_text(sw)
print(sum(len(a["terms"]) for a in data), "terms")
