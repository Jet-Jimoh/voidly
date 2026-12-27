// Which countries touch by land. Worked out from the Iron Rails world map, then
// checked by hand; every border is listed from both sides.
const TABLE = `
Afghanistan: China, Iran, Pakistan, Tajikistan, Turkmenistan, Uzbekistan
Albania: Greece, Kosovo, Montenegro, North Macedonia
Algeria: Libya, Mali, Mauritania, Morocco, Niger, Tunisia, Western Sahara
Angola: DR Congo, Namibia, Republic of the Congo, Zambia
Argentina: Bolivia, Brazil, Chile, Paraguay, Uruguay
Armenia: Azerbaijan, Georgia, Iran, Turkey
Austria: Czechia, Germany, Hungary, Italy, Slovakia, Slovenia, Switzerland
Azerbaijan: Armenia, Georgia, Iran, Russia, Turkey
Bangladesh: India, Myanmar
Belarus: Latvia, Lithuania, Poland, Russia, Ukraine
Belgium: France, Germany, Luxembourg, Netherlands
Belize: Guatemala, Mexico
Benin: Burkina Faso, Niger, Nigeria, Togo
Bhutan: China, India
Bolivia: Argentina, Brazil, Chile, Paraguay, Peru
Bosnia and Herzegovina: Croatia, Montenegro, Serbia
Botswana: Namibia, South Africa, Zambia, Zimbabwe
Brazil: Argentina, Bolivia, Colombia, Guyana, Paraguay, Peru, Suriname, Uruguay, Venezuela
Brunei: Malaysia
Bulgaria: Greece, North Macedonia, Romania, Serbia, Turkey
Burkina Faso: Benin, Ghana, Ivory Coast, Mali, Niger, Togo
Burundi: DR Congo, Rwanda, Tanzania
Cambodia: Laos, Thailand, Vietnam
Cameroon: Central African Republic, Chad, Equatorial Guinea, Gabon, Nigeria, Republic of the Congo
Canada: United States
Central African Republic: Cameroon, Chad, DR Congo, Republic of the Congo, South Sudan, Sudan
Chad: Cameroon, Central African Republic, Libya, Niger, Nigeria, Sudan
Chile: Argentina, Bolivia, Peru
China: Afghanistan, Bhutan, India, Kazakhstan, Kyrgyzstan, Laos, Mongolia, Myanmar, Nepal, North Korea, Pakistan, Russia, Tajikistan, Vietnam
Colombia: Brazil, Ecuador, Panama, Peru, Venezuela
Costa Rica: Nicaragua, Panama
Croatia: Bosnia and Herzegovina, Hungary, Montenegro, Serbia, Slovenia
Czechia: Austria, Germany, Poland, Slovakia
DR Congo: Angola, Burundi, Central African Republic, Republic of the Congo, Rwanda, South Sudan, Tanzania, Uganda, Zambia
Denmark: Germany
Djibouti: Eritrea, Ethiopia, Somalia, Somaliland
Dominican Republic: Haiti
Ecuador: Colombia, Peru
Egypt: Israel, Libya, Palestine, Sudan
El Salvador: Guatemala, Honduras
Equatorial Guinea: Cameroon, Gabon
Eritrea: Djibouti, Ethiopia, Sudan
Estonia: Latvia, Russia
Eswatini: Mozambique, South Africa
Ethiopia: Djibouti, Eritrea, Kenya, Somalia, Somaliland, South Sudan, Sudan
Finland: Norway, Russia, Sweden
France: Belgium, Germany, Italy, Luxembourg, Spain, Switzerland
Gabon: Cameroon, Equatorial Guinea, Republic of the Congo
Gambia: Senegal
Georgia: Armenia, Azerbaijan, Russia, Turkey
Germany: Austria, Belgium, Czechia, Denmark, France, Luxembourg, Netherlands, Poland, Switzerland
Ghana: Burkina Faso, Ivory Coast, Togo
Greece: Albania, Bulgaria, North Macedonia, Turkey
Guatemala: Belize, El Salvador, Honduras, Mexico
Guinea: Guinea-Bissau, Ivory Coast, Liberia, Mali, Senegal, Sierra Leone
Guinea-Bissau: Guinea, Senegal
Guyana: Brazil, Suriname, Venezuela
Haiti: Dominican Republic
Honduras: El Salvador, Guatemala, Nicaragua
Hungary: Austria, Croatia, Romania, Serbia, Slovakia, Slovenia, Ukraine
India: Bangladesh, Bhutan, China, Myanmar, Nepal, Pakistan
Indonesia: Malaysia, Papua New Guinea, Timor-Leste
Iran: Afghanistan, Armenia, Azerbaijan, Iraq, Pakistan, Turkey, Turkmenistan
Iraq: Iran, Jordan, Kuwait, Saudi Arabia, Syria, Turkey
Ireland: United Kingdom
Israel: Egypt, Jordan, Lebanon, Palestine, Syria
Italy: Austria, France, Slovenia, Switzerland
Ivory Coast: Burkina Faso, Ghana, Guinea, Liberia, Mali
Jordan: Iraq, Israel, Palestine, Saudi Arabia, Syria
Kazakhstan: China, Kyrgyzstan, Russia, Turkmenistan, Uzbekistan
Kenya: Ethiopia, Somalia, South Sudan, Tanzania, Uganda
Kosovo: Albania, Montenegro, North Macedonia, Serbia
Kuwait: Iraq, Saudi Arabia
Kyrgyzstan: China, Kazakhstan, Tajikistan, Uzbekistan
Laos: Cambodia, China, Myanmar, Thailand, Vietnam
Latvia: Belarus, Estonia, Lithuania, Russia
Lebanon: Israel, Syria
Lesotho: South Africa
Liberia: Guinea, Ivory Coast, Sierra Leone
Libya: Algeria, Chad, Egypt, Niger, Sudan, Tunisia
Lithuania: Belarus, Latvia, Poland, Russia
Luxembourg: Belgium, France, Germany
Malawi: Mozambique, Tanzania, Zambia
Malaysia: Brunei, Indonesia, Thailand
Mali: Algeria, Burkina Faso, Guinea, Ivory Coast, Mauritania, Niger, Senegal
Mauritania: Algeria, Mali, Senegal, Western Sahara
Mexico: Belize, Guatemala, United States
Moldova: Romania, Ukraine
Mongolia: China, Russia
Montenegro: Albania, Bosnia and Herzegovina, Croatia, Kosovo, Serbia
Morocco: Algeria, Western Sahara
Mozambique: Eswatini, Malawi, South Africa, Tanzania, Zambia, Zimbabwe
Myanmar: Bangladesh, China, India, Laos, Thailand
Namibia: Angola, Botswana, South Africa, Zambia
Nepal: China, India
Netherlands: Belgium, Germany
Nicaragua: Costa Rica, Honduras
Niger: Algeria, Benin, Burkina Faso, Chad, Libya, Mali, Nigeria
Nigeria: Benin, Cameroon, Chad, Niger
North Korea: China, Russia, South Korea
North Macedonia: Albania, Bulgaria, Greece, Kosovo, Serbia
Norway: Finland, Russia, Sweden
Oman: Saudi Arabia, United Arab Emirates, Yemen
Pakistan: Afghanistan, China, India, Iran
Palestine: Egypt, Israel, Jordan
Panama: Colombia, Costa Rica
Papua New Guinea: Indonesia
Paraguay: Argentina, Bolivia, Brazil
Peru: Bolivia, Brazil, Chile, Colombia, Ecuador
Poland: Belarus, Czechia, Germany, Lithuania, Russia, Slovakia, Ukraine
Portugal: Spain
Qatar: Saudi Arabia
Republic of the Congo: Angola, Cameroon, Central African Republic, DR Congo, Gabon
Romania: Bulgaria, Hungary, Moldova, Serbia, Ukraine
Russia: Azerbaijan, Belarus, China, Estonia, Finland, Georgia, Kazakhstan, Latvia, Lithuania, Mongolia, North Korea, Norway, Poland, Ukraine
Rwanda: Burundi, DR Congo, Tanzania, Uganda
Saudi Arabia: Iraq, Jordan, Kuwait, Oman, Qatar, United Arab Emirates, Yemen
Senegal: Gambia, Guinea, Guinea-Bissau, Mali, Mauritania
Serbia: Bosnia and Herzegovina, Bulgaria, Croatia, Hungary, Kosovo, Montenegro, North Macedonia, Romania
Sierra Leone: Guinea, Liberia
Slovakia: Austria, Czechia, Hungary, Poland, Ukraine
Slovenia: Austria, Croatia, Hungary, Italy
Somalia: Djibouti, Ethiopia, Kenya, Somaliland
Somaliland: Djibouti, Ethiopia, Somalia
South Africa: Botswana, Eswatini, Lesotho, Mozambique, Namibia, Zimbabwe
South Korea: North Korea
South Sudan: Central African Republic, DR Congo, Ethiopia, Kenya, Sudan, Uganda
Spain: France, Portugal
Sudan: Central African Republic, Chad, Egypt, Eritrea, Ethiopia, Libya, South Sudan
Suriname: Brazil, Guyana
Sweden: Finland, Norway
Switzerland: Austria, France, Germany, Italy
Syria: Iraq, Israel, Jordan, Lebanon, Turkey
Tajikistan: Afghanistan, China, Kyrgyzstan, Uzbekistan
Tanzania: Burundi, DR Congo, Kenya, Malawi, Mozambique, Rwanda, Uganda, Zambia
Thailand: Cambodia, Laos, Malaysia, Myanmar
Timor-Leste: Indonesia
Togo: Benin, Burkina Faso, Ghana
Tunisia: Algeria, Libya
Turkey: Armenia, Azerbaijan, Bulgaria, Georgia, Greece, Iran, Iraq, Syria
Turkmenistan: Afghanistan, Iran, Kazakhstan, Uzbekistan
Uganda: DR Congo, Kenya, Rwanda, South Sudan, Tanzania
Ukraine: Belarus, Hungary, Moldova, Poland, Romania, Russia, Slovakia
United Arab Emirates: Oman, Saudi Arabia
United Kingdom: Ireland
United States: Canada, Mexico
Uruguay: Argentina, Brazil
Uzbekistan: Afghanistan, Kazakhstan, Kyrgyzstan, Tajikistan, Turkmenistan
Venezuela: Brazil, Colombia, Guyana
Vietnam: Cambodia, China, Laos
Western Sahara: Algeria, Mauritania, Morocco
Yemen: Oman, Saudi Arabia
Zambia: Angola, Botswana, DR Congo, Malawi, Mozambique, Namibia, Tanzania, Zimbabwe
Zimbabwe: Botswana, Mozambique, South Africa, Zambia
`;

export const BORDERS: ReadonlyMap<string, readonly string[]> = new Map(
    TABLE.trim().split("\n").map((row) => {
        const [name, list] = row.split(": ");
        return [name, list.split(", ")] as const;
    }),
);

/** Pairs that only meet through a faraway territory or a disputed area: not a hop, but no heart lost either. */
const ODD = new Set(["Brazil|France", "France|Suriname", "Morocco|Spain", "Spain|United Kingdom", "Cyprus|United Kingdom", "Canada|Denmark", "Canada|Greenland", "France|Netherlands", "Mauritania|Morocco"]);

export const isOddBorder = (a: string, b: string): boolean => ODD.has([a, b].sort().join("|"));

/** Real countries that are too small to be drawn on this map. */
export const TOO_SMALL = new Set(["andorra", "liechtenstein", "monaco", "san marino", "vatican", "vatican city", "singapore", "malta", "bahrain", "maldives", "hong kong", "gibraltar"]);

/** Fewest hops from one country to every other it can reach by land. */
export function hopsFrom(start: string): Map<string, number> {
    const dist = new Map([[start, 0]]);
    const queue = [start];
    for (const at of queue) {
        for (const next of BORDERS.get(at) ?? []) {
            if (dist.has(next)) continue;
            dist.set(next, dist.get(at)! + 1);
            queue.push(next);
        }
    }
    return dist;
}

/** One shortest way from a to b, both ends included (empty if there is none). */
export function shortestWay(a: string, b: string): string[] {
    const left = hopsFrom(b);
    if (!left.has(a)) return [];
    const way = [a];
    while (way[way.length - 1] !== b) {
        const at = way[way.length - 1];
        way.push(BORDERS.get(at)!.find((n) => left.get(n) === left.get(at)! - 1)!);
    }
    return way;
}
