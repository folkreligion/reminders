"""Generates the category symbol lists for the web (src/lib/icons.ts, Lucide)
and the iPhone (ios/Reminders/Model/Icons.swift, SF Symbols) from one table,
so a category shows the same picture everywhere. Run: python3 scripts/icons.py"""

ICONS = [  # name, SF Symbol, Lucide icon
    ("home", "house.fill", "House"), ("building", "building.2.fill", "Building2"), ("sofa", "sofa.fill", "Sofa"),
    ("bed", "bed.double.fill", "BedDouble"), ("bath", "bathtub.fill", "Bath"), ("lamp", "lamp.desk.fill", "Lamp"),
    ("door", "door.left.hand.closed", "DoorClosed"), ("key", "key.fill", "Key"), ("lock", "lock.fill", "Lock"),
    ("tools", "wrench.and.screwdriver.fill", "Wrench"), ("hammer", "hammer.fill", "Hammer"), ("paint", "paintbrush.fill", "Paintbrush"),
    ("cleaning", "bubbles.and.sparkles.fill", "SprayCan"), ("laundry", "washer.fill", "WashingMachine"), ("trash", "trash.fill", "Trash2"),
    ("work", "briefcase.fill", "Briefcase"), ("laptop", "laptopcomputer", "Laptop"), ("code", "chevron.left.forwardslash.chevron.right", "Code"),
    ("doc", "doc.text.fill", "FileText"), ("folder", "folder.fill", "Folder"), ("paperclip", "paperclip", "Paperclip"),
    ("printer", "printer.fill", "Printer"), ("chart", "chart.bar.fill", "ChartColumn"), ("pencil", "pencil", "Pencil"),
    ("mail", "envelope.fill", "Mail"), ("phone", "phone.fill", "Phone"), ("chat", "bubble.left.fill", "MessageCircle"),
    ("calendar", "calendar", "Calendar"), ("clock", "clock.fill", "Clock"), ("alarm", "alarm.fill", "AlarmClock"),
    ("hourglass", "hourglass", "Hourglass"), ("bell", "bell.fill", "Bell"), ("bookmark", "bookmark.fill", "Bookmark"),
    ("star", "star.fill", "Star"), ("flag", "flag.fill", "Flag"), ("target", "target", "Target"),
    ("idea", "lightbulb.fill", "Lightbulb"), ("list", "list.bullet", "List"), ("box", "shippingbox.fill", "Package"),
    ("cart", "cart.fill", "ShoppingCart"), ("basket", "basket.fill", "ShoppingBasket"), ("bag", "bag.fill", "ShoppingBag"),
    ("tag", "tag.fill", "Tag"), ("gift", "gift.fill", "Gift"), ("money", "dollarsign.circle.fill", "DollarSign"),
    ("card", "creditcard.fill", "CreditCard"), ("cash", "banknote.fill", "Banknote"), ("receipt", "receipt.fill", "Receipt"),
    ("food", "fork.knife", "Utensils"), ("coffee", "cup.and.saucer.fill", "Coffee"), ("kitchen", "refrigerator.fill", "Refrigerator"),
    ("carrot", "carrot.fill", "Carrot"), ("fish", "fish.fill", "Fish"), ("cake", "birthday.cake.fill", "Cake"),
    ("wine", "wineglass.fill", "Wine"), ("takeout", "takeoutbag.and.cup.and.straw.fill", "Pizza"),
    ("health", "cross.case.fill", "BriefcaseMedical"), ("pill", "pills.fill", "Pill"), ("syringe", "syringe.fill", "Syringe"),
    ("stethoscope", "stethoscope", "Stethoscope"), ("heart", "heart.fill", "Heart"), ("brain", "brain.head.profile", "Brain"),
    ("fitness", "dumbbell.fill", "Dumbbell"), ("walk", "figure.walk", "Footprints"), ("bike", "bicycle", "Bike"),
    ("swim", "figure.pool.swim", "Waves"), ("trophy", "trophy.fill", "Trophy"), ("medal", "medal.fill", "Medal"),
    ("car", "car.fill", "Car"), ("fuel", "fuelpump.fill", "Fuel"), ("bus", "bus.fill", "Bus"),
    ("train", "tram.fill", "TrainFront"), ("plane", "airplane", "Plane"), ("boat", "sailboat.fill", "Sailboat"),
    ("ship", "ferry.fill", "Ship"), ("map", "map.fill", "Map"), ("pin", "mappin", "MapPin"),
    ("globe", "globe", "Globe"), ("tent", "tent.fill", "Tent"), ("mountain", "mountain.2.fill", "Mountain"),
    ("tree", "tree.fill", "TreePine"), ("leaf", "leaf.fill", "Leaf"), ("flower", "camera.macro", "Flower"),
    ("sun", "sun.max.fill", "Sun"), ("moon", "moon.fill", "Moon"), ("cloud", "cloud.fill", "Cloud"),
    ("snow", "snowflake", "Snowflake"), ("umbrella", "umbrella.fill", "Umbrella"), ("fire", "flame.fill", "Flame"),
    ("drop", "drop.fill", "Droplet"), ("bolt", "bolt.fill", "Zap"), ("sparkles", "sparkles", "Sparkles"),
    ("people", "person.2.fill", "Users"), ("person", "person.fill", "User"), ("baby", "stroller.fill", "Baby"),
    ("smile", "face.smiling", "Smile"), ("hand", "hand.raised.fill", "Hand"), ("thumbs", "hand.thumbsup.fill", "ThumbsUp"),
    ("pet", "pawprint.fill", "PawPrint"), ("dog", "dog.fill", "Dog"), ("cat", "cat.fill", "Cat"),
    ("bird", "bird.fill", "Bird"), ("school", "graduationcap.fill", "GraduationCap"), ("book", "book.fill", "BookOpen"),
    ("library", "books.vertical.fill", "Library"), ("newspaper", "newspaper.fill", "Newspaper"), ("faith", "building.columns.fill", "Landmark"),
    ("cross", "cross.fill", "Cross"), ("film", "film.fill", "Film"), ("tv", "tv.fill", "Tv"),
    ("music", "music.note", "Music"), ("headphones", "headphones", "Headphones"), ("mic", "mic.fill", "Mic"),
    ("guitar", "guitars.fill", "Guitar"), ("palette", "paintpalette.fill", "Palette"), ("camera", "camera.fill", "Camera"),
    ("game", "gamecontroller.fill", "Gamepad2"), ("puzzle", "puzzlepiece.fill", "Puzzle"), ("dice", "dice.fill", "Dices"),
    ("ticket", "ticket.fill", "Ticket"), ("scissors", "scissors", "Scissors"), ("glasses", "eyeglasses", "Glasses"),
    ("shirt", "tshirt.fill", "Shirt"), ("wifi", "wifi", "Wifi"), ("battery", "battery.100", "BatteryFull"),
    ("gear", "gearshape.fill", "Settings"), ("shield", "shield.fill", "Shield"), ("truck", "truck.box.fill", "Truck"),
]

COLORS = [
    "#2563eb", "#0ea5e9", "#06b6d4", "#0f8b8d", "#14b8a6", "#10b981", "#16a34a", "#65a30d",
    "#84cc16", "#ca8a04", "#f2a541", "#f59e0b", "#ea580c", "#e4572e", "#dc2626", "#be123c",
    "#db2777", "#ec4899", "#c026d3", "#9333ea", "#7c3aed", "#4f46e5", "#0b2545", "#334155",
    "#64748b", "#78716c", "#92400e", "#57534e",
]

names = sorted({l for _, _, l in ICONS})
assert len({n for n, _, _ in ICONS}) == len(ICONS), "duplicate names"
ts = ["// Generated by scripts/icons.py; edit the table there.", "import {", "  " + ", ".join(names) + ",", "  type LucideIcon,", '} from "lucide-react";', "",
      "/** Category symbols (Lucide: open source, ISC license). The iPhone shows the same names as SF Symbols. */",
      "export const ICONS: Record<string, LucideIcon> = {"]
ts += [f"  {k}: {l}," for k, _, l in ICONS]
ts += ["};", "", "export const ICON_NAMES = Object.keys(ICONS);", "", "/** Category colors, shared with the iPhone app. */",
       "export const COLORS = [" + ", ".join(f'"{c}"' for c in COLORS) + "];", ""]
open("src/lib/icons.ts", "w").write("\n".join(ts))

sw = ["// Generated by scripts/icons.py; edit the table there.", "", "/// Category symbols, matching src/lib/icons.ts on the web (same names).", "enum Icons {",
      "    static let all: [(name: String, symbol: String)] = ["]
sw += [f'        ("{k}", "{s}"),' for k, s, _ in ICONS]
sw += ["    ]", "", "    /// Category colors, shared with the web.", "    static let colors = [" + ", ".join(f'"{c}"' for c in COLORS) + "]", "",
       "    static func symbol(_ name: String?) -> String? {", "        guard let name else { return nil }", "        return all.first { $0.name == name }?.symbol", "    }", "}", ""]
open("ios/Reminders/Model/Icons.swift", "w").write("\n".join(sw))
print(len(ICONS), "symbols,", len(COLORS), "colors")
