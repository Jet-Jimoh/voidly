// Country facts for World Guesser. Positions are rough centres (degrees),
// populations in millions (rounded, mid-2020s). Tier 1 = very well known,
// 2 = known, 3 = harder. Facts never name the country itself.

export type Continent = "Africa" | "Asia" | "Europe" | "North America" | "South America" | "Oceania";

export interface Country {
    name: string;
    tier: 1 | 2 | 3;
    continent: Continent;
    capital: string;
    lat: number;
    lon: number;
    pop: number;
    language: string;
    flag: string[]; // colour names, see FLAG_COLORS
    fact: string;
    aliases: string[];
}

export const FLAG_COLORS: Record<string, string> = {
    red: "#d62828",
    white: "#f8fafc",
    blue: "#1d4ed8",
    lightblue: "#60a5fa",
    green: "#15803d",
    yellow: "#facc15",
    orange: "#f97316",
    black: "#111827",
    maroon: "#7f1d1d",
};

type Row = [string, 1 | 2 | 3, Continent, string, number, number, number, string, string, string, string?];

const ROWS: Row[] = [
    // --- North America
    ["United States", 1, "North America", "Washington, D.C.", 39, -98, 335, "English", "red white blue", "Has 50 states and the Grand Canyon", "usa|us|america|united states of america"],
    ["Canada", 1, "North America", "Ottawa", 57, -101, 40, "English and French", "red white", "Its flag has a maple leaf", ""],
    ["Mexico", 1, "North America", "Mexico City", 23, -102, 129, "Spanish", "green white red", "Home of the ancient city of Teotihuacan and tacos al pastor", ""],
    ["Cuba", 1, "North America", "Havana", 21.5, -79, 11, "Spanish", "blue white red", "Caribbean island famous for vintage cars and cigars", ""],
    ["Jamaica", 1, "North America", "Kingston", 18.1, -77.3, 2.8, "English", "green yellow black", "Birthplace of reggae music", ""],
    ["Guatemala", 2, "North America", "Guatemala City", 15.5, -90.3, 18, "Spanish", "lightblue white", "Mayan ruins of Tikal stand in its rainforest", ""],
    ["Honduras", 2, "North America", "Tegucigalpa", 14.8, -86.6, 10, "Spanish", "blue white", "Its flag has five blue stars", ""],
    ["Costa Rica", 2, "North America", "San José", 9.9, -84.2, 5.2, "Spanish", "blue white red", "Abolished its army in 1948", ""],
    ["Panama", 2, "North America", "Panama City", 8.5, -80.1, 4.4, "Spanish", "red white blue", "A famous canal links two oceans here", ""],
    ["Dominican Republic", 2, "North America", "Santo Domingo", 18.9, -70.5, 11, "Spanish", "blue white red", "Shares the island of Hispaniola with a neighbour", "dominican"],
    ["Haiti", 2, "North America", "Port-au-Prince", 19, -72.7, 11.7, "French and Haitian Creole", "blue red", "First nation founded by a successful slave revolt", ""],
    ["Nicaragua", 3, "North America", "Managua", 12.9, -85.2, 7, "Spanish", "blue white", "Has a huge lake with freshwater sharks", ""],
    ["El Salvador", 3, "North America", "San Salvador", 13.8, -88.9, 6.3, "Spanish", "blue white", "Smallest country in Central America by area", "salvador"],
    ["Belize", 3, "North America", "Belmopan", 17.2, -88.7, 0.4, "English", "blue red white", "Famous Great Blue Hole dive site", ""],
    ["Bahamas", 3, "North America", "Nassau", 24.7, -77.8, 0.4, "English", "lightblue yellow black", "Archipelago of about 700 islands", "the bahamas"],
    ["Trinidad and Tobago", 3, "North America", "Port of Spain", 10.7, -61.3, 1.5, "English", "red white black", "Birthplace of the steelpan drum", "trinidad"],
    // --- South America
    ["Brazil", 1, "South America", "Brasília", -10, -52, 216, "Portuguese", "green yellow blue white", "Most of the Amazon rainforest lies here", ""],
    ["Argentina", 1, "South America", "Buenos Aires", -35, -65, 46, "Spanish", "lightblue white yellow", "Birthplace of the tango", ""],
    ["Chile", 1, "South America", "Santiago", -33, -71, 19.6, "Spanish", "red white blue", "Long and thin, with the Atacama Desert in the north", ""],
    ["Peru", 1, "South America", "Lima", -10, -76, 34, "Spanish", "red white", "Machu Picchu sits in its mountains", ""],
    ["Colombia", 1, "South America", "Bogotá", 4, -73, 52, "Spanish", "yellow blue red", "World famous for its coffee and emeralds", ""],
    ["Venezuela", 2, "South America", "Caracas", 7, -66, 28, "Spanish", "yellow blue red white", "Angel Falls, the highest waterfall on Earth", ""],
    ["Ecuador", 2, "South America", "Quito", -1.5, -78.4, 18, "Spanish", "yellow blue red", "Named after the line that crosses it; owns the Galápagos", ""],
    ["Bolivia", 2, "South America", "Sucre (and La Paz)", -16.7, -64.7, 12.4, "Spanish", "red yellow green", "Salar de Uyuni, the largest salt flat in the world", ""],
    ["Uruguay", 2, "South America", "Montevideo", -32.8, -56, 3.4, "Spanish", "white blue yellow", "Won the first football World Cup in 1930", ""],
    ["Paraguay", 2, "South America", "Asunción", -23.4, -58.4, 6.9, "Spanish and Guaraní", "red white blue", "Landlocked, with a flag that differs front and back", ""],
    ["Guyana", 3, "South America", "Georgetown", 4.9, -58.9, 0.8, "English", "green yellow red black white", "Only English-speaking country in South America", ""],
    ["Suriname", 3, "South America", "Paramaribo", 4, -56, 0.6, "Dutch", "green white red yellow", "Smallest country in South America", ""],
    // --- Europe
    ["United Kingdom", 1, "Europe", "London", 54, -2.5, 68, "English", "red white blue", "Big Ben and double-decker buses", "uk|britain|great britain|england|scotland|wales"],
    ["France", 1, "Europe", "Paris", 46.5, 2.5, 68, "French", "blue white red", "The Eiffel Tower", ""],
    ["Germany", 1, "Europe", "Berlin", 51, 10.4, 84, "German", "black red yellow", "Famous for Oktoberfest and the autobahn", ""],
    ["Italy", 1, "Europe", "Rome", 42.8, 12.5, 59, "Italian", "green white red", "Shaped like a boot; home of pizza", ""],
    ["Spain", 1, "Europe", "Madrid", 40.2, -3.6, 48, "Spanish", "red yellow", "Flamenco and the Sagrada Família", ""],
    ["Portugal", 1, "Europe", "Lisbon", 39.6, -8, 10.4, "Portuguese", "green red yellow", "Westernmost country of mainland Europe", ""],
    ["Netherlands", 1, "Europe", "Amsterdam", 52.2, 5.5, 17.9, "Dutch", "red white blue", "Windmills, tulips and lots of land below sea level", "holland|the netherlands"],
    ["Belgium", 1, "Europe", "Brussels", 50.6, 4.6, 11.8, "Dutch, French and German", "black yellow red", "Famous for waffles, chocolate and comics", ""],
    ["Switzerland", 1, "Europe", "Bern", 46.8, 8.2, 8.8, "German, French and Italian", "red white", "Alps, watches and neutral in wars", ""],
    ["Austria", 1, "Europe", "Vienna", 47.6, 14.1, 9.1, "German", "red white", "Mozart's birthplace", ""],
    ["Ireland", 1, "Europe", "Dublin", 53.2, -8, 5.3, "English and Irish", "green white orange", "The Emerald Isle", "eire|republic of ireland"],
    ["Iceland", 1, "Europe", "Reykjavík", 65, -18.6, 0.4, "Icelandic", "blue white red", "Land of volcanoes, geysers and glaciers", ""],
    ["Norway", 1, "Europe", "Oslo", 64.5, 12, 5.5, "Norwegian", "red white blue", "Coast cut by deep fjords", ""],
    ["Sweden", 1, "Europe", "Stockholm", 62.2, 15.6, 10.5, "Swedish", "blue yellow", "Hands out the Nobel Prizes", ""],
    ["Finland", 1, "Europe", "Helsinki", 64.5, 26, 5.6, "Finnish and Swedish", "white blue", "Land of a thousand lakes and saunas", ""],
    ["Denmark", 1, "Europe", "Copenhagen", 56, 10, 5.9, "Danish", "red white", "Home of LEGO", ""],
    ["Poland", 1, "Europe", "Warsaw", 52, 19.4, 37, "Polish", "white red", "Birthplace of Marie Curie and Chopin", ""],
    ["Greece", 1, "Europe", "Athens", 39.1, 22, 10.4, "Greek", "blue white", "Birthplace of the Olympic Games", ""],
    ["Russia", 1, "Europe", "Moscow", 61.5, 96, 144, "Russian", "white blue red", "Largest country in the world by area", "russian federation"],
    ["Ukraine", 1, "Europe", "Kyiv", 49, 31.4, 37, "Ukrainian", "blue yellow", "Largest country entirely within Europe", ""],
    ["Czechia", 2, "Europe", "Prague", 49.8, 15.5, 10.9, "Czech", "white red blue", "Drinks the most beer per person", "czech republic"],
    ["Hungary", 2, "Europe", "Budapest", 47.2, 19.4, 9.6, "Hungarian", "red white green", "The Rubik's Cube was invented here", ""],
    ["Romania", 2, "Europe", "Bucharest", 45.9, 24.9, 19, "Romanian", "blue yellow red", "Transylvania and the Dracula legend", ""],
    ["Bulgaria", 2, "Europe", "Sofia", 42.7, 25.5, 6.4, "Bulgarian", "white green red", "Famous for rose oil and yogurt", ""],
    ["Serbia", 2, "Europe", "Belgrade", 44.1, 20.8, 6.6, "Serbian", "red blue white", "The Danube and Sava rivers meet in its capital", ""],
    ["Croatia", 2, "Europe", "Zagreb", 45.1, 15.2, 3.9, "Croatian", "red white blue", "A checkerboard on its flag; Adriatic islands", ""],
    ["Slovakia", 2, "Europe", "Bratislava", 48.7, 19.7, 5.4, "Slovak", "white blue red", "Has the most castles per person in the world", ""],
    ["Belarus", 2, "Europe", "Minsk", 53.7, 28, 9.2, "Belarusian and Russian", "red green white", "Home of Europe's oldest primeval forest", ""],
    ["Lithuania", 2, "Europe", "Vilnius", 55.2, 23.9, 2.9, "Lithuanian", "yellow green red", "Basketball is its national passion", ""],
    ["Latvia", 2, "Europe", "Riga", 56.9, 24.6, 1.9, "Latvian", "maroon white", "Its capital is famous for Art Nouveau buildings", ""],
    ["Estonia", 2, "Europe", "Tallinn", 58.6, 25, 1.4, "Estonian", "blue black white", "Pioneer of online voting and e-residency", ""],
    ["Slovenia", 3, "Europe", "Ljubljana", 46.1, 14.8, 2.1, "Slovene", "white blue red", "Lake Bled with an island church", ""],
    ["Bosnia and Herzegovina", 3, "Europe", "Sarajevo", 43.9, 17.7, 3.2, "Bosnian, Croatian and Serbian", "blue yellow white", "The old bridge of Mostar", "bosnia"],
    ["Albania", 3, "Europe", "Tirana", 41.2, 20.2, 2.8, "Albanian", "red black", "A double-headed eagle on its flag", ""],
    ["North Macedonia", 3, "Europe", "Skopje", 41.6, 21.7, 1.8, "Macedonian", "red yellow", "Lake Ohrid, one of the oldest lakes in Europe", "macedonia"],
    ["Montenegro", 3, "Europe", "Podgorica", 42.7, 19.4, 0.6, "Montenegrin", "red yellow", "The Bay of Kotor", ""],
    ["Moldova", 3, "Europe", "Chișinău", 47.4, 28.4, 2.5, "Romanian", "blue yellow red", "Home of huge underground wine cellars", ""],
    ["Luxembourg", 3, "Europe", "Luxembourg", 49.8, 6.1, 0.7, "Luxembourgish, French and German", "red white lightblue", "Last grand duchy in the world", ""],
    ["Malta", 3, "Europe", "Valletta", 35.9, 14.4, 0.5, "Maltese and English", "white red", "Tiny island nation with ancient temples", ""],
    ["Cyprus", 3, "Europe", "Nicosia", 35, 33.2, 1.3, "Greek and Turkish", "white orange green", "The island's shape is drawn on its flag", ""],
    // --- Asia
    ["China", 1, "Asia", "Beijing", 35.9, 104.2, 1410, "Mandarin Chinese", "red yellow", "The Great Wall", "prc"],
    ["Japan", 1, "Asia", "Tokyo", 36.2, 138.3, 124, "Japanese", "white red", "Mount Fuji and bullet trains", ""],
    ["India", 1, "Asia", "New Delhi", 22, 79, 1430, "Hindi and English", "orange white green blue", "The Taj Mahal", ""],
    ["South Korea", 1, "Asia", "Seoul", 36.5, 127.9, 52, "Korean", "white red blue black", "Home of K-pop", "korea|republic of korea"],
    ["Indonesia", 1, "Asia", "Jakarta", -2.5, 118, 278, "Indonesian", "red white", "World's largest island country", ""],
    ["Thailand", 1, "Asia", "Bangkok", 15.9, 101, 72, "Thai", "red white blue", "Was never colonised; famous for pad thai", ""],
    ["Vietnam", 1, "Asia", "Hanoi", 16, 107.8, 99, "Vietnamese", "red yellow", "Ha Long Bay's limestone islands", "viet nam"],
    ["Philippines", 1, "Asia", "Manila", 12.9, 121.8, 117, "Filipino and English", "blue red white yellow", "Made of over 7,000 islands", ""],
    ["Saudi Arabia", 1, "Asia", "Riyadh", 24, 45, 36, "Arabic", "green white", "Home of Mecca", "saudi"],
    ["Turkey", 1, "Asia", "Ankara", 39, 35.2, 85, "Turkish", "red white", "Its largest city spans two continents", "turkiye"],
    ["Iran", 1, "Asia", "Tehran", 32.4, 53.7, 89, "Persian", "green white red", "Famous for Persian carpets", "persia"],
    ["Pakistan", 1, "Asia", "Islamabad", 30.4, 69.3, 240, "Urdu and English", "green white", "K2, the world's second-highest mountain", ""],
    ["Israel", 1, "Asia", "Jerusalem", 31.4, 35, 9.8, "Hebrew", "white blue", "The Dead Sea is on its border", ""],
    ["Iraq", 2, "Asia", "Baghdad", 33.2, 43.7, 45, "Arabic and Kurdish", "red white black green", "Ancient Mesopotamia, between two great rivers", ""],
    ["Syria", 2, "Asia", "Damascus", 34.8, 39, 23, "Arabic", "red white black green", "Its capital is one of the oldest cities on Earth", ""],
    ["Jordan", 2, "Asia", "Amman", 31, 36.5, 11.3, "Arabic", "black white green red", "The rose-red city of Petra", ""],
    ["Lebanon", 2, "Asia", "Beirut", 33.9, 35.9, 5.4, "Arabic", "red white green", "A cedar tree on its flag", ""],
    ["United Arab Emirates", 2, "Asia", "Abu Dhabi", 23.4, 53.8, 10, "Arabic", "green white black red", "The world's tallest building", "uae|emirates"],
    ["Qatar", 2, "Asia", "Doha", 25.3, 51.2, 2.7, "Arabic", "maroon white", "Hosted the 2022 football World Cup", ""],
    ["Kuwait", 2, "Asia", "Kuwait City", 29.3, 47.5, 4.3, "Arabic", "green white red black", "Small, oil-rich state at the top of the Gulf", ""],
    ["Oman", 2, "Asia", "Muscat", 21, 57, 4.6, "Arabic", "red white green", "Famous for frankincense", ""],
    ["Yemen", 2, "Asia", "Sana'a", 15.6, 48, 34, "Arabic", "red white black", "Mud-brick skyscrapers of Shibam", ""],
    ["Afghanistan", 2, "Asia", "Kabul", 33.9, 67.7, 41, "Pashto and Dari", "black red green", "The Hindu Kush mountains", ""],
    ["Bangladesh", 2, "Asia", "Dhaka", 23.7, 90.4, 172, "Bengali", "green red", "Largest river delta in the world", ""],
    ["Sri Lanka", 2, "Asia", "Colombo (and Kotte)", 7.9, 80.8, 22, "Sinhala and Tamil", "yellow maroon orange green", "Teardrop-shaped island famous for tea", "ceylon"],
    ["Nepal", 2, "Asia", "Kathmandu", 28.4, 84.1, 30, "Nepali", "red blue white", "Only non-rectangular national flag; Mount Everest", ""],
    ["Malaysia", 2, "Asia", "Kuala Lumpur", 4.2, 102, 34, "Malay", "red white blue yellow", "The Petronas Twin Towers", ""],
    ["Singapore", 2, "Asia", "Singapore", 1.35, 103.8, 5.9, "English, Malay, Mandarin and Tamil", "red white", "A city-state at the tip of a peninsula", ""],
    ["Myanmar", 2, "Asia", "Naypyidaw", 21.9, 95.9, 54, "Burmese", "yellow green red white", "Thousands of temples on the plains of Bagan", "burma"],
    ["Cambodia", 2, "Asia", "Phnom Penh", 12.6, 104.9, 17, "Khmer", "blue red white", "A temple, Angkor Wat, is on its flag", ""],
    ["Mongolia", 2, "Asia", "Ulaanbaatar", 46.9, 103.8, 3.4, "Mongolian", "red blue yellow", "Most sparsely populated country; land of Genghis Khan", ""],
    ["Kazakhstan", 2, "Asia", "Astana", 48, 67, 20, "Kazakh and Russian", "lightblue yellow", "Largest landlocked country in the world", ""],
    ["North Korea", 2, "Asia", "Pyongyang", 40.3, 127.5, 26, "Korean", "red blue white", "One of the world's most closed-off countries", "dprk"],
    ["Taiwan", 2, "Asia", "Taipei", 23.7, 121, 23.4, "Mandarin Chinese", "red blue white", "Makes most of the world's advanced computer chips", ""],
    ["Georgia", 3, "Asia", "Tbilisi", 42.3, 43.4, 3.7, "Georgian", "white red", "Has made wine for about 8,000 years", ""],
    ["Armenia", 3, "Asia", "Yerevan", 40.1, 45, 2.8, "Armenian", "red blue orange", "First country to adopt Christianity as a state religion", ""],
    ["Azerbaijan", 3, "Asia", "Baku", 40.1, 47.6, 10.1, "Azerbaijani", "lightblue red green", "The Land of Fire, with ever-burning gas flames", ""],
    ["Uzbekistan", 3, "Asia", "Tashkent", 41.4, 64.6, 36, "Uzbek", "lightblue white green red", "Silk Road cities of Samarkand and Bukhara", ""],
    ["Turkmenistan", 3, "Asia", "Ashgabat", 39, 59.6, 6.5, "Turkmen", "green red white", "A burning gas crater called the Door to Hell", ""],
    ["Kyrgyzstan", 3, "Asia", "Bishkek", 41.2, 74.8, 7, "Kyrgyz and Russian", "red yellow", "A yurt roof is drawn on its flag", ""],
    ["Tajikistan", 3, "Asia", "Dushanbe", 38.9, 71.3, 10, "Tajik", "red white green", "More than nine tenths of it is mountains", ""],
    ["Laos", 3, "Asia", "Vientiane", 19.9, 102.5, 7.6, "Lao", "red blue white", "Only landlocked country in Southeast Asia", ""],
    ["Bhutan", 3, "Asia", "Thimphu", 27.5, 90.4, 0.8, "Dzongkha", "yellow orange white", "Measures Gross National Happiness; a dragon on its flag", ""],
    ["Maldives", 3, "Asia", "Malé", 3.2, 73.2, 0.5, "Dhivehi", "red green white", "The lowest-lying country in the world", ""],
    ["Brunei", 3, "Asia", "Bandar Seri Begawan", 4.5, 114.7, 0.45, "Malay", "yellow white black red", "A small sultanate on the island of Borneo", ""],
    ["Bahrain", 3, "Asia", "Manama", 26, 50.55, 1.5, "Arabic", "red white", "An island kingdom in the Persian Gulf", ""],
    // --- Africa
    ["Egypt", 1, "Africa", "Cairo", 26.8, 30.8, 112, "Arabic", "red white black yellow", "The Pyramids of Giza", ""],
    ["South Africa", 1, "Africa", "Pretoria (and Cape Town)", -30.6, 22.9, 62, "Zulu, Xhosa, Afrikaans, English and more", "red blue green yellow black white", "Table Mountain and twelve official languages", ""],
    ["Nigeria", 1, "Africa", "Abuja", 9.1, 8.7, 224, "English", "green white", "Africa's most populous country", ""],
    ["Kenya", 1, "Africa", "Nairobi", 0, 37.9, 55, "Swahili and English", "black red green white", "Great wildebeest migration and champion runners", ""],
    ["Morocco", 1, "Africa", "Rabat", 31.8, -7.1, 37, "Arabic and Berber", "red green", "Markets of Marrakesh and the Atlas Mountains", ""],
    ["Ethiopia", 2, "Africa", "Addis Ababa", 9.1, 40.5, 126, "Amharic", "green yellow red blue", "Where coffee was first discovered", ""],
    ["Ghana", 2, "Africa", "Accra", 7.9, -1, 34, "English", "red yellow green black", "One of the world's biggest cocoa growers", ""],
    ["Algeria", 2, "Africa", "Algiers", 28, 1.7, 46, "Arabic and Berber", "green white red", "Largest country in Africa by area", ""],
    ["Tunisia", 2, "Africa", "Tunis", 34, 9.5, 12.5, "Arabic", "red white", "Ruins of ancient Carthage", ""],
    ["Libya", 2, "Africa", "Tripoli", 26.3, 17.2, 7, "Arabic", "red black green white", "Almost all of it is Sahara desert", ""],
    ["Tanzania", 2, "Africa", "Dodoma", -6.4, 34.9, 67, "Swahili and English", "green yellow black lightblue", "Mount Kilimanjaro, Africa's highest peak", ""],
    ["Uganda", 2, "Africa", "Kampala", 1.4, 32.3, 48, "English and Swahili", "black yellow red white", "Source of the Nile at Lake Victoria; mountain gorillas", ""],
    ["DR Congo", 2, "Africa", "Kinshasa", -4, 21.8, 102, "French", "lightblue yellow red", "Second-largest rainforest in the world", "democratic republic of the congo|drc|congo|zaire"],
    ["Angola", 2, "Africa", "Luanda", -11.2, 17.9, 36, "Portuguese", "red black yellow", "Kalandula Falls and a long Atlantic coast", ""],
    ["Madagascar", 2, "Africa", "Antananarivo", -18.8, 46.9, 30, "Malagasy and French", "white red green", "Island where lemurs live in the wild", ""],
    ["Senegal", 2, "Africa", "Dakar", 14.5, -14.5, 18, "French", "green yellow red", "Westernmost point of mainland Africa", ""],
    ["Cameroon", 2, "Africa", "Yaoundé", 7.4, 12.4, 28, "French and English", "green red yellow", "Called 'Africa in miniature' for its varied land", ""],
    ["Zimbabwe", 2, "Africa", "Harare", -19, 29.2, 16, "English, Shona and Ndebele", "green yellow red black white", "Victoria Falls on its border; ruins of Great Zimbabwe", ""],
    ["Sudan", 3, "Africa", "Khartoum", 12.9, 30.2, 48, "Arabic and English", "red white black green", "Has more ancient pyramids than any other country", ""],
    ["South Sudan", 3, "Africa", "Juba", 7.9, 30, 11, "English", "black red green white blue yellow", "The world's newest country, from 2011", ""],
    ["Somalia", 3, "Africa", "Mogadishu", 5.2, 46.2, 18, "Somali and Arabic", "lightblue white", "Longest coastline of mainland Africa", ""],
    ["Mali", 3, "Africa", "Bamako", 17.6, -4, 23, "Bambara and French", "green yellow red", "The ancient city of Timbuktu", ""],
    ["Niger", 3, "Africa", "Niamey", 17.6, 8.1, 27, "French and Hausa", "orange white green", "Named after the great river in its southwest", ""],
    ["Chad", 3, "Africa", "N'Djamena", 15.5, 18.7, 18, "French and Arabic", "blue yellow red", "A huge lake on its border has shrunk dramatically", ""],
    ["Zambia", 3, "Africa", "Lusaka", -13.1, 27.8, 20, "English", "green red black orange", "Shares Victoria Falls; big copper producer", ""],
    ["Mozambique", 3, "Africa", "Maputo", -18.7, 35.5, 33, "Portuguese", "green black yellow white red", "Its flag shows a rifle", ""],
    ["Botswana", 3, "Africa", "Gaborone", -22.3, 24.7, 2.6, "English and Setswana", "lightblue black white", "The Okavango Delta and lots of elephants", ""],
    ["Namibia", 3, "Africa", "Windhoek", -22.9, 18.5, 2.6, "English", "blue red green white yellow", "Giant red sand dunes of the Namib, the oldest desert", ""],
    ["Rwanda", 3, "Africa", "Kigali", -1.9, 29.9, 14, "Kinyarwanda, French and English", "lightblue yellow green", "Land of a thousand hills", ""],
    ["Ivory Coast", 3, "Africa", "Yamoussoukro", 7.5, -5.5, 29, "French", "orange white green", "World's biggest grower of cocoa beans", "cote d'ivoire"],
    ["Mauritania", 3, "Africa", "Nouakchott", 21, -10.9, 4.9, "Arabic", "green yellow red", "The giant 'Eye of the Sahara' rock formation", ""],
    ["Eritrea", 3, "Africa", "Asmara", 15.2, 39.8, 3.7, "Tigrinya, Arabic and English", "green red blue yellow", "Its capital is full of 1930s Italian-era buildings", ""],
    ["Malawi", 3, "Africa", "Lilongwe", -13.3, 34.3, 21, "English and Chichewa", "black red green", "A lake with more fish species than any other", ""],
    ["Burkina Faso", 3, "Africa", "Ouagadougou", 12.2, -1.6, 23, "French", "red green yellow", "Its name means 'land of honest people'", "burkina"],
    ["Liberia", 3, "Africa", "Monrovia", 6.4, -9.4, 5.4, "English", "red white blue", "Founded for freed American slaves; flag like the stars and stripes", ""],
    ["Sierra Leone", 3, "Africa", "Freetown", 8.5, -11.8, 8.8, "English", "green white blue", "Its capital was founded as a home for freed slaves", ""],
    ["Gabon", 3, "Africa", "Libreville", -0.8, 11.6, 2.4, "French", "green yellow blue", "Nearly nine tenths covered by rainforest", ""],
    ["Lesotho", 3, "Africa", "Maseru", -29.6, 28.2, 2.3, "Sesotho and English", "blue white green black", "Completely surrounded by one other country", ""],
    ["Djibouti", 3, "Africa", "Djibouti", 11.8, 42.6, 1.1, "French and Arabic", "lightblue green white red", "Lake Assal, the lowest point in Africa", ""],
    // --- Oceania
    ["Australia", 1, "Oceania", "Canberra", -25.3, 133.8, 27, "English", "blue red white", "Kangaroos and the Great Barrier Reef", ""],
    ["New Zealand", 1, "Oceania", "Wellington", -41.5, 172.5, 5.2, "English and Māori", "blue red white", "More sheep than people; the kiwi bird", "aotearoa"],
    ["Papua New Guinea", 3, "Oceania", "Port Moresby", -6.3, 143.9, 10, "Tok Pisin, English and Hiri Motu", "red black yellow white", "Over 800 languages are spoken here", "png"],
    ["Fiji", 3, "Oceania", "Suva", -17.7, 178, 0.9, "English, Fijian and Hindi", "lightblue red white blue", "A rugby-mad nation of about 330 islands", ""],
];

export const COUNTRIES: Country[] = ROWS.map(([name, tier, continent, capital, lat, lon, pop, language, flag, fact, aliases]) => ({
    name, tier, continent, capital, lat, lon, pop, language,
    flag: flag.split(" "),
    fact,
    aliases: (aliases ?? "").split("|").filter(Boolean),
}));

const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");

/** The country a typed answer means (exact name or a known alias), or null. */
export function findCountry(text: string): Country | null {
    const t = norm(text);
    if (!t) return null;
    for (const c of COUNTRIES) {
        if (norm(c.name) === t) return c;
    }
    for (const c of COUNTRIES) {
        if (c.aliases.some((a) => norm(a) === t)) return c; // aliases are "|"-separated in the rows
    }
    return null;
}

/** Names starting with (or containing) what's typed, for the suggestion list. */
export function suggest(text: string, limit = 6): Country[] {
    const t = norm(text);
    if (!t) return [];
    const starts = COUNTRIES.filter((c) => norm(c.name).startsWith(t) || c.aliases.some((a) => norm(a).startsWith(t)));
    const has = COUNTRIES.filter((c) => !starts.includes(c) && norm(c.name).includes(t));
    return [...starts, ...has].sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
}

const R = 6371;
const rad = (d: number): number => (d * Math.PI) / 180;

/** Great-circle distance between two countries' centres, in km. */
export function distanceKm(a: Country, b: Country): number {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from a to b, degrees clockwise from north. */
export function bearing(a: Country, b: Country): number {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
