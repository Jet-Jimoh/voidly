// North America: coastline, lakes, and every state, province and country
// with its main cities. Cities are "Name lon lat size" (size 1 small town –
// 5 huge city). Borders on the map are drawn between cities, so they follow
// the real ones only roughly.

import type { MapData } from "./world";

export const NORTH_AMERICA: MapData = {
    id: "na",
    name: "North America",
    lonC: -96, latC: 36, latRef: 38,
    land: [
        // Mainland, from Alaska's corner down the Pacific, round Central America,
        // up the Gulf and Atlantic, along Labrador and round Hudson Bay.
        [-141, 61.5, -136, 58.5, -133, 56, -130.5, 54.6, -130.2, 53.4, -128, 51.6, -127.6, 50.6, -125, 48.6, -124.7, 48.3, -124.1, 46.9, -124, 46.2, -124, 44, -124.5, 42.8, -124.2, 41, -123.8, 39.5, -122.6, 37.8, -121.9, 36.6, -120.6, 34.6, -118.5, 33.9, -117.3, 32.6, -116.7, 31.5, -116, 30.3, -115, 29.4, -114.2, 28, -114.2, 27.2, -112.8, 26.1, -112.2, 24.7, -110.9, 23.6, -109.9, 22.8, -109.5, 23.4, -110.3, 24.3, -111.3, 25.9, -112.4, 27.6, -113.4, 29.2, -114.8, 31.7, -113.5, 31.2, -112.1, 29.9, -110.9, 27.8, -109.4, 26.3, -108.4, 25.1, -106.4, 23.1, -105.6, 22, -105.3, 20.5, -104.4, 19, -102.2, 17.9, -100, 16.9, -97.6, 15.9, -95.2, 16.1, -93.5, 15.6, -92.3, 14.5, -91, 13.9, -89.2, 13.4, -87.6, 13.1, -86.5, 12, -85.7, 11, -85.8, 9.9, -84.7, 9.4, -83.6, 8.4, -82.5, 8.1, -81, 7.6, -80.2, 7.3, -79.6, 8.8, -78.4, 8.3, -77.3, 8.3, -77.4, 8.8, -77.9, 9.3, -79.6, 9.6, -81.5, 8.9, -82.9, 9.7, -83.6, 10.9, -83.7, 12.4, -83.5, 13.6, -83.3, 15, -84.6, 15.9, -86, 16, -87.9, 15.8, -88.6, 15.8, -88.3, 16.5, -88.1, 18.4, -87.6, 19.5, -87.3, 20.8, -87.1, 21.5, -88.5, 21.6, -90.3, 21.2, -90.6, 19.8, -91.8, 18.6, -94.4, 18.2, -96, 19.1, -97.2, 20.9, -97.7, 22.2, -97.7, 24.6, -97.2, 25.9, -97.2, 27.8, -96.4, 28.4, -94.8, 29.3, -93.8, 29.7, -91.5, 29.4, -89.4, 29, -89.6, 30.1, -88, 30.5, -86.5, 30.4, -85.2, 29.7, -83.8, 29.9, -82.8, 28.2, -82.1, 26.8, -81.7, 25.9, -80.9, 25.1, -80.3, 25.3, -80, 26.6, -80.5, 28.4, -81.3, 30.2, -81.1, 32, -79.9, 32.7, -78.5, 33.8, -77, 34.6, -75.5, 35.3, -75.9, 36.9, -75.6, 37.6, -75, 38.7, -74, 39.6, -73.9, 40.5, -72, 41, -70.6, 41.5, -69.9, 41.8, -70.7, 42.6, -70.2, 43.6, -68.5, 44.3, -67, 44.8, -65.8, 45.2, -64.5, 45.4, -65.3, 45.7, -64.8, 45.9, -64.4, 45.4, -66.2, 44.6, -66.2, 43.8, -65.4, 43.5, -63.6, 44.4, -61.2, 45.2, -59.8, 46, -60.4, 47, -61.5, 46.7, -62.5, 45.8, -64.4, 46.3, -64.8, 47.4, -65.4, 47.9, -64.3, 48.6, -65.4, 49.2, -67.5, 49.1, -69.2, 48.2, -70.6, 47.2, -71, 47, -70.3, 47.9, -69, 48.7, -67.2, 49.4, -66.4, 50.1, -64, 50.2, -60.5, 50.2, -57.1, 51.4, -55.8, 52.2, -56.3, 53.6, -58, 54.4, -60, 55.5, -61.5, 56.6, -62.4, 58, -64.4, 60.4, -64.8, 61.5, -78.2, 61.5, -77.6, 58.6, -76.6, 56.4, -77.4, 55.4, -79, 54.6, -79.5, 51.6, -80.4, 51.3, -81.6, 52.3, -82.3, 53, -82.2, 55.1, -85, 55.3, -88, 56.5, -90.5, 57.2, -92.6, 57, -94.2, 58.6, -94.8, 59.8, -94.4, 61.5],
        // Newfoundland
        [-59.3, 47.6, -56.2, 47.6, -55.4, 46.9, -53.6, 46.6, -52.6, 47.3, -52.8, 48.1, -53.6, 49.3, -55.5, 49.8, -55.4, 51.6, -56.8, 51.3, -57.8, 50.2, -58.7, 49.1],
        // Vancouver Island
        [-128.4, 50.8, -127.2, 50, -125.6, 48.9, -123.3, 48.3, -123.9, 49.1, -125.2, 49.9, -127.3, 50.9],
        // Prince Edward Island
        [-64.4, 46.7, -63.6, 46.2, -62.1, 45.95, -62, 46.45, -63.3, 46.55],
        // Cuba
        [-84.9, 21.9, -84, 22.7, -82.5, 23.15, -80.5, 23.05, -77.8, 21.9, -75.6, 21.1, -74.1, 20.25, -75.1, 19.85, -77.6, 19.85, -77.3, 20.7, -78.7, 21.5, -80.5, 21.9, -81.8, 22.15, -82.9, 22.05, -84.3, 21.8],
        // Hispaniola
        [-74.4, 18.6, -73.4, 19.9, -71.7, 19.95, -69.9, 19.65, -68.3, 18.6, -69.9, 18.2, -71.4, 17.6, -72.8, 18.1, -74.5, 18.3, -72.8, 18.6, -73.1, 19.6, -72.3, 19.75, -72.4, 18.9],
        // Jamaica
        [-78.4, 18.45, -76.3, 18.3, -76.2, 17.85, -77.2, 17.7, -78.3, 18.15],
        // Key West
        [-81.9, 24.52, -81.65, 24.52, -81.65, 24.64, -81.9, 24.64],
        // Puerto Rico
        [-67.3, 18.52, -65.6, 18.45, -65.6, 17.95, -67.2, 17.9],
    ],
    water: [
        [-92.2, 46.7, -90, 46.6, -87.5, 46.45, -84.6, 46.45, -84.8, 47.9, -86.3, 48.7, -88.4, 48.4, -89.6, 47.9, -91.5, 47.25], // Superior
        [-87.8, 41.65, -87.1, 41.62, -86.4, 42.6, -86.2, 44.2, -85, 45.75, -86.5, 45.9, -87.5, 44.7, -87.85, 43.3], // Michigan
        [-84.5, 45.8, -83, 46.05, -81.5, 45.95, -80.1, 45.2, -80.6, 44.5, -81.7, 44, -82.4, 43.05, -82.6, 44, -83.4, 44.05, -83.4, 45], // Huron
        [-83.4, 41.72, -82, 41.5, -80.5, 41.95, -79.05, 42.75, -80.5, 42.6, -82.4, 42.05], // Erie
        [-79.75, 43.28, -78, 43.37, -76.3, 43.5, -76.2, 44.1, -77.5, 44.02, -79.3, 43.65], // Ontario
        [-112.9, 41.6, -112.2, 41.6, -112.15, 40.85, -112.75, 40.7], // Great Salt Lake
        [-98.9, 53.8, -96.3, 54, -97, 51.8, -96.7, 50.3, -97.2, 50.4, -98.1, 51.7], // Lake Winnipeg
    ],
    regions: `
USA|Alabama|Birmingham -86.80 33.52 3, Montgomery -86.30 32.37 2, Mobile -88.04 30.69 2, Huntsville -86.59 34.73 2
USA|Arizona|Phoenix -112.07 33.45 5, Tucson -110.97 32.22 3, Flagstaff -111.65 35.20 1, Yuma -114.62 32.69 1, Kingman -114.05 35.19 1
USA|Arkansas|Little Rock -92.29 34.75 2, Fayetteville -94.16 36.06 2, Fort Smith -94.40 35.39 1, Jonesboro -90.70 35.84 1
USA|California|Los Angeles -118.24 34.05 5, San Francisco -122.42 37.77 5, San Diego -117.16 32.72 4, Sacramento -121.49 38.58 4, Fresno -119.79 36.74 3, Bakersfield -119.02 35.37 2, Redding -122.39 40.59 1, Eureka -124.16 40.80 1, Palm Springs -116.54 33.83 1
USA|Colorado|Denver -104.99 39.74 4, Colorado Springs -104.82 38.83 3, Grand Junction -108.55 39.06 1, Pueblo -104.61 38.25 1, Durango CO -107.88 37.27 1, Fort Collins -105.08 40.59 2
USA|Connecticut|Hartford -72.68 41.76 3, New Haven -72.93 41.31 2
USA|Delaware|Wilmington -75.55 39.74 2, Dover -75.52 39.16 1
USA|Florida|Miami -80.19 25.76 5, Tampa -82.46 27.95 4, Orlando -81.38 28.54 4, Jacksonville -81.66 30.33 3, Tallahassee -84.28 30.44 2, Pensacola -87.22 30.42 2, Key West -81.78 24.56 1, Fort Myers -81.87 26.64 2
USA|Georgia|Atlanta -84.39 33.75 5, Savannah -81.10 32.08 2, Augusta -81.97 33.47 2, Macon -83.63 32.84 1, Columbus GA -84.99 32.46 2
USA|Idaho|Boise -116.20 43.62 2, Idaho Falls -112.03 43.49 1, Coeur d'Alene -116.78 47.68 1, Pocatello -112.45 42.87 1, Twin Falls -114.46 42.56 1
USA|Illinois|Chicago -87.63 41.88 5, Springfield -89.65 39.78 1, Peoria -89.59 40.69 2, Rockford -89.09 42.27 2, Carbondale -89.22 37.73 1
USA|Indiana|Indianapolis -86.16 39.77 4, Fort Wayne -85.14 41.08 2, Evansville -87.57 37.97 2, South Bend -86.25 41.68 2
USA|Iowa|Des Moines -93.61 41.59 3, Cedar Rapids -91.67 41.98 2, Sioux City -96.40 42.50 1, Davenport -90.58 41.52 2, Mason City -93.20 43.15 1
USA|Kansas|Wichita -97.34 37.69 3, Topeka -95.69 39.05 2, Dodge City -100.02 37.75 1, Salina -97.61 38.84 1, Hays -99.33 38.88 1
USA|Kentucky|Louisville -85.76 38.25 3, Lexington -84.50 38.04 3, Bowling Green -86.44 36.99 1, Paducah -88.60 37.08 1, Pikeville -82.52 37.48 1
USA|Louisiana|New Orleans -90.07 29.95 4, Baton Rouge -91.15 30.45 3, Shreveport -93.75 32.53 2, Lafayette -92.02 30.22 2, Monroe -92.12 32.51 1
USA|Maine|Portland ME -70.26 43.66 2, Bangor -68.77 44.80 1, Augusta ME -69.78 44.31 1, Presque Isle -68.01 46.68 1
USA|Maryland|Baltimore -76.61 39.29 4, Annapolis -76.49 38.98 1, Hagerstown -77.72 39.64 1, Salisbury -75.60 38.36 1
USA|Massachusetts|Boston -71.06 42.36 5, Worcester -71.80 42.26 2, Springfield MA -72.59 42.10 2, Pittsfield -73.25 42.45 1
USA|Michigan|Detroit -83.05 42.33 5, Grand Rapids -85.67 42.96 3, Lansing -84.56 42.73 2, Traverse City -85.62 44.76 1, Marquette -87.40 46.54 1, Flint -83.69 43.01 2
USA|Minnesota|Minneapolis -93.27 44.98 5, Duluth -92.10 46.79 2, Rochester MN -92.46 44.02 2, St. Cloud -94.16 45.56 1, Bemidji -94.88 47.47 1
USA|Mississippi|Jackson -90.18 32.30 2, Gulfport -89.09 30.37 2, Tupelo -88.70 34.26 1, Hattiesburg -89.29 31.33 1, Greenville MS -91.06 33.41 1
USA|Missouri|Kansas City -94.58 39.10 4, St. Louis -90.20 38.63 4, Springfield MO -93.29 37.21 2, Columbia -92.33 38.95 2, Cape Girardeau -89.52 37.31 1
USA|Montana|Billings -108.50 45.78 2, Missoula -114.00 46.87 1, Great Falls -111.30 47.50 1, Helena -112.03 46.59 1, Bozeman -111.04 45.68 1, Glasgow -106.64 48.20 1, Miles City -105.84 46.41 1
USA|Nebraska|Omaha -95.93 41.26 3, Lincoln -96.68 40.81 2, North Platte -100.77 41.12 1, Scottsbluff -103.66 41.87 1, Grand Island -98.34 40.92 1
USA|Nevada|Las Vegas -115.14 36.17 4, Reno -119.81 39.53 2, Elko -115.76 40.83 1, Ely -114.89 39.25 1, Tonopah -117.23 38.07 1
USA|New Hampshire|Manchester -71.45 42.99 2, Concord -71.54 43.21 1, Berlin NH -71.19 44.47 1
USA|New Jersey|Newark -74.17 40.74 3, Trenton -74.76 40.22 2, Atlantic City -74.42 39.36 1
USA|New Mexico|Albuquerque -106.65 35.08 3, Santa Fe -105.94 35.69 1, Las Cruces -106.76 32.32 2, Roswell -104.52 33.39 1, Farmington -108.21 36.73 1, Gallup -108.74 35.53 1
USA|New York|New York -74.01 40.71 5, Buffalo -78.88 42.89 3, Albany -73.76 42.65 2, Syracuse -76.15 43.05 2, Rochester NY -77.61 43.16 3, Plattsburgh -73.45 44.70 1, Binghamton -75.92 42.10 1
USA|North Carolina|Charlotte -80.84 35.23 4, Raleigh -78.64 35.78 4, Greensboro -79.79 36.07 2, Asheville -82.55 35.60 1, Wilmington NC -77.94 34.23 2
USA|North Dakota|Fargo -96.79 46.88 2, Bismarck -100.78 46.81 1, Minot -101.30 48.23 1, Williston -103.62 48.15 1, Grand Forks -97.03 47.93 1
USA|Ohio|Columbus -82.99 39.96 4, Cleveland -81.69 41.50 4, Cincinnati -84.51 39.10 4, Toledo -83.54 41.65 2, Dayton -84.19 39.76 2
USA|Oklahoma|Oklahoma City -97.52 35.47 3, Tulsa -95.99 36.15 3, Lawton -98.39 34.60 1, Woodward -99.39 36.43 1, Guymon -101.48 36.68 1
USA|Oregon|Portland -122.68 45.52 4, Eugene -123.09 44.05 2, Medford -122.87 42.33 1, Bend -121.31 44.06 1, Pendleton -118.79 45.67 1, Burns -119.05 43.59 1
USA|Pennsylvania|Philadelphia -75.17 39.95 5, Pittsburgh -79.99 40.44 4, Harrisburg -76.88 40.27 2, Erie -80.09 42.13 2, Scranton -75.66 41.41 2, State College -77.86 40.79 1
USA|Rhode Island|Providence -71.41 41.82 3
USA|South Carolina|Columbia SC -81.03 34.00 2, Charleston -79.93 32.78 2, Greenville -82.40 34.85 2, Myrtle Beach -78.89 33.69 1
USA|South Dakota|Sioux Falls -96.73 43.54 2, Rapid City -103.23 44.08 1, Pierre -100.35 44.37 1, Aberdeen -98.49 45.46 1
USA|Tennessee|Nashville -86.78 36.16 4, Memphis -90.05 35.15 3, Knoxville -83.92 35.96 2, Chattanooga -85.31 35.05 2, Jackson TN -88.81 35.61 1
USA|Texas|Houston -95.37 29.76 5, Dallas -96.80 32.78 5, San Antonio -98.49 29.42 4, Austin -97.74 30.27 4, El Paso -106.49 31.76 3, Amarillo -101.83 35.22 2, Lubbock -101.86 33.58 2, Corpus Christi -97.40 27.80 2, Midland -102.08 31.99 2, Laredo -99.51 27.56 2, Brownsville -97.50 25.95 2, Abilene -99.73 32.45 1, Tyler -95.30 32.35 1
USA|Utah|Salt Lake City -111.89 40.76 3, Provo -111.66 40.23 2, St. George -113.58 37.10 1, Moab -109.55 38.57 1, Ogden -111.97 41.22 2, Cedar City -113.06 37.68 1
USA|Vermont|Burlington -73.21 44.48 1, Montpelier -72.58 44.26 1, Rutland -72.97 43.61 1
USA|Virginia|Virginia Beach -75.98 36.85 3, Richmond -77.44 37.54 3, Roanoke -79.94 37.27 2, Washington DC -77.04 38.91 5, Charlottesville -78.48 38.03 1
USA|Washington|Seattle -122.33 47.61 5, Spokane -117.43 47.66 2, Yakima -120.51 46.60 1, Tacoma -122.44 47.25 2, Wenatchee -120.31 47.42 1, Bellingham -122.48 48.75 1, Olympia -122.90 47.04 1
USA|West Virginia|Charleston WV -81.63 38.35 1, Morgantown -79.96 39.63 1, Huntington -82.45 38.42 1, Beckley -81.19 37.78 1
USA|Wisconsin|Milwaukee -87.91 43.04 4, Madison -89.40 43.07 3, Green Bay -88.02 44.51 2, Eau Claire -91.50 44.81 1, Wausau -89.63 44.96 1
USA|Wyoming|Cheyenne -104.82 41.14 1, Casper -106.31 42.87 1, Jackson WY -110.76 43.48 1, Sheridan -106.96 44.80 1, Rock Springs -109.20 41.59 1
Canada|British Columbia|Vancouver -123.12 49.28 5, Victoria -123.37 48.43 2, Kelowna -119.50 49.89 2, Prince George -122.75 53.92 1, Kamloops -120.33 50.67 1, Prince Rupert -130.32 54.32 1, Fort St. John -120.85 56.25 1, Cranbrook -115.77 49.51 1
Canada|Alberta|Calgary -114.07 51.05 4, Edmonton -113.49 53.55 4, Red Deer -113.81 52.27 1, Lethbridge -112.84 49.69 1, Fort McMurray -111.38 56.73 1, Grande Prairie -118.79 55.17 1, Medicine Hat -110.68 50.04 1
Canada|Saskatchewan|Saskatoon -106.67 52.13 2, Regina -104.62 50.45 2, Prince Albert -105.75 53.20 1, Swift Current -107.80 50.29 1, La Ronge -105.28 55.10 1, Lloydminster -110.00 53.28 1
Canada|Manitoba|Winnipeg -97.14 49.90 3, Brandon -99.95 49.85 1, Thompson -97.86 55.74 1, Churchill -94.17 58.70 1, The Pas -101.25 53.83 1
Canada|Ontario|Toronto -79.38 43.65 5, Ottawa -75.70 45.42 4, Hamilton -79.87 43.26 3, London ON -81.25 42.98 2, Sudbury -81.00 46.49 1, Thunder Bay -89.25 48.38 1, Windsor -83.03 42.32 2, Timmins -81.33 48.48 1, Kingston ON -76.49 44.23 1, Sioux Lookout -91.92 50.10 1, Moosonee -80.65 51.27 1, Sault Ste. Marie -84.33 46.52 1
Canada|Quebec|Montreal -73.57 45.50 5, Quebec City -71.21 46.81 3, Sherbrooke -71.89 45.40 2, Saguenay -71.07 48.43 1, Rimouski -68.52 48.45 1, Val-d'Or -77.78 48.10 1, Sept-Îles -66.38 50.21 1, Chibougamau -74.36 49.91 1, Gaspé -64.48 48.83 1, Radisson -77.62 53.79 1, Schefferville -66.82 54.80 1
Canada|New Brunswick|Moncton -64.78 46.09 1, Saint John -66.06 45.27 1, Fredericton -66.64 45.96 1, Bathurst -65.65 47.62 1, Edmundston -68.32 47.37 1
Canada|Nova Scotia|Halifax -63.57 44.65 3, Sydney NS -60.19 46.14 1, Yarmouth -66.12 43.84 1, Truro -63.28 45.36 1
Canada|Prince Edward Island|Charlottetown -63.13 46.24 1
Canada|Newfoundland and Labrador|St. John's -52.71 47.56 2, Corner Brook -57.95 48.95 1, Gander -54.61 48.95 1, Goose Bay -60.42 53.30 1, Labrador City -66.91 52.94 1
Mexico|Baja California|Tijuana -117.04 32.51 4, Mexicali -115.45 32.62 3, Ensenada -116.60 31.87 2, San Quintín -115.94 30.56 1
Mexico|Baja California Sur|La Paz -110.31 24.14 2, Cabo San Lucas -109.92 22.95 1, Guerrero Negro -114.05 27.96 1, Loreto -111.34 26.01 1
Mexico|Sonora|Hermosillo -110.96 29.07 3, Ciudad Obregón -109.93 27.48 2, Nogales -110.94 31.31 2, Guaymas -110.90 27.95 1, San Luis Río Colorado -114.77 32.46 1
Mexico|Chihuahua|Chihuahua -106.09 28.63 3, Ciudad Juárez -106.42 31.69 4, Parral -105.67 26.93 1, Nuevo Casas Grandes -107.91 30.42 1, Ojinaga -104.41 29.56 1
Mexico|Coahuila|Saltillo -101.00 25.42 3, Torreón -103.41 25.54 3, Piedras Negras -100.52 28.70 1, Monclova -101.42 26.91 1
Mexico|Nuevo León|Monterrey -100.32 25.69 5, Linares -99.57 24.86 1, Sabinas Hidalgo -100.18 26.51 1
Mexico|Tamaulipas|Reynosa -98.28 26.09 3, Matamoros -97.51 25.84 2, Tampico -97.86 22.25 3, Nuevo Laredo -99.51 27.46 2, Ciudad Victoria -99.14 23.74 2
Mexico|Sinaloa|Culiacán -107.39 24.81 3, Mazatlán -106.41 23.25 2, Los Mochis -108.99 25.79 2
Mexico|Durango|Durango -104.66 24.03 2, Santiago Papasquiaro -105.42 25.04 1
Mexico|Zacatecas|Zacatecas -102.58 22.77 2, Fresnillo -102.87 23.17 1
Mexico|San Luis Potosí|San Luis Potosí -100.98 22.15 3, Ciudad Valles -99.02 21.99 1, Matehuala -100.64 23.65 1
Mexico|Nayarit|Tepic -104.89 21.50 2
Mexico|Jalisco|Guadalajara -103.35 20.67 5, Puerto Vallarta -105.23 20.65 2, Lagos de Moreno -101.93 21.36 1
Mexico|Aguascalientes|Aguascalientes -102.29 21.88 3
Mexico|Guanajuato|León -101.68 21.12 4, Irapuato -101.35 20.67 2, Celaya -100.81 20.52 2
Mexico|Querétaro|Querétaro -100.39 20.59 3
Mexico|Hidalgo|Pachuca -98.73 20.10 2
Mexico|Mexico City|Mexico City -99.13 19.43 5, Toluca -99.66 19.29 3
Mexico|Michoacán|Morelia -101.19 19.71 3, Uruapan -102.06 19.41 2, Lázaro Cárdenas -102.20 17.98 1
Mexico|Colima|Colima -103.72 19.24 1, Manzanillo -104.32 19.07 1
Mexico|Guerrero|Acapulco -99.88 16.87 3, Chilpancingo -99.50 17.55 1, Zihuatanejo -101.55 17.66 1
Mexico|Morelos|Cuernavaca -99.23 18.92 2
Mexico|Puebla|Puebla -98.21 19.04 4, Tehuacán -97.39 18.46 1, Tlaxcala -98.24 19.32 1
Mexico|Veracruz|Veracruz -96.13 19.17 3, Xalapa -96.92 19.54 2, Coatzacoalcos -94.46 18.12 2, Poza Rica -97.46 20.53 2
Mexico|Oaxaca|Oaxaca -96.73 17.07 2, Salina Cruz -95.20 16.20 1, Puerto Escondido -97.07 15.88 1
Mexico|Chiapas|Tuxtla Gutiérrez -93.12 16.75 3, Tapachula -92.26 14.91 2, San Cristóbal -92.64 16.74 1, Palenque -91.98 17.51 1
Mexico|Tabasco|Villahermosa -92.93 17.99 3
Mexico|Campeche|Campeche -90.53 19.84 2, Ciudad del Carmen -91.83 18.64 1, Escárcega -90.74 18.61 1
Mexico|Yucatán|Mérida -89.59 20.97 3, Valladolid -88.20 20.69 1
Mexico|Quintana Roo|Cancún -86.90 21.16 3, Chetumal -88.30 18.50 1, Playa del Carmen -87.10 20.63 1
Guatemala|Guatemala|Guatemala City -90.51 14.63 4, Quetzaltenango -91.52 14.84 2, Flores -89.89 16.93 1, Puerto Barrios -88.59 15.70 1
Belize|Belize|Belize City -88.25 17.50 1, Belmopan -88.77 17.25 1
El Salvador|El Salvador|San Salvador -89.19 13.69 3, San Miguel -88.18 13.48 1
Honduras|Honduras|Tegucigalpa -87.19 14.07 3, San Pedro Sula -88.03 15.50 3, La Ceiba -86.79 15.72 1
Nicaragua|Nicaragua|Managua -86.25 12.11 3, León NI -86.88 12.43 1, Bluefields -83.80 12.01 1
Costa Rica|Costa Rica|San José -84.09 9.93 3, Limón -83.05 9.99 1, Liberia -85.44 10.63 1
Panama|Panama|Panama City -79.52 8.98 3, Colón -79.90 9.33 1, David -82.43 8.43 1
Cuba|Cuba|Havana -82.37 23.10 4, Santiago de Cuba -75.82 20.05 2, Camagüey -77.92 21.38 2, Santa Clara -79.96 22.41 1, Pinar del Río -83.70 22.42 1
Jamaica|Jamaica|Kingston -76.79 18.01 2, Montego Bay -77.92 18.44 1
Haiti|Haiti|Port-au-Prince -72.34 18.54 3, Cap-Haïtien -72.20 19.72 1
Dominican Republic|Dominican Republic|Santo Domingo -69.93 18.49 3, Santiago DR -70.70 19.45 2, Punta Cana -68.40 18.60 1
Puerto Rico|Puerto Rico|San Juan -66.11 18.42 3, Ponce -66.61 18.03 1
`,
};
