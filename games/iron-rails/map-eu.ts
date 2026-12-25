// Europe, from Portugal to Ukraine and up to the Arctic Circle. Big countries
// are split into their states or regions, small ones are one region each.
// Cities are "Name lon lat size".

import type { MapData } from "./world";

export const EUROPE: MapData = {
    id: "eu",
    name: "Europe",
    lonC: 12, latC: 51, latRef: 50,
    land: [
        // The mainland, from the Arctic edge round Norway, Denmark, the Atlantic,
        // the Mediterranean and the Black Sea. The Baltic is cut out below.
        [33.5, 66.5, 13.2, 66.5, 12.3, 65.6, 11.2, 64.9, 10.1, 64.3, 9.3, 63.8, 8.3, 63.5, 7, 62.95, 5.6, 62.3, 4.9, 61.6, 4.85, 60.8, 5, 60.3, 5.25, 59.6, 5.45, 58.9, 5.7, 58.5, 6.6, 58.05, 7.9, 57.95, 9.1, 58.6, 10.1, 59, 10.7, 59.05, 11.1, 59.05, 11.6, 58.4, 11.75, 57.75, 12.2, 57.2, 12.65, 56.55, 12.55, 56.15, 12.25, 56.15, 11.8, 55.98, 11.05, 55.75, 10.65, 56.15, 10.55, 56.55, 10.35, 57.05, 10.6, 57.75, 9.9, 57.6, 8.6, 57.15, 8.1, 56.6, 8.1, 55.95, 8.25, 55.55, 8.65, 54.95, 8.85, 54.1, 8.5, 53.6, 7.05, 53.45, 6.05, 53.5, 4.75, 53, 4.5, 52.25, 4, 51.95, 3.35, 51.4, 2.5, 51.1, 1.6, 50.95, 1.55, 50.2, 0.2, 49.7, -1, 49.4, -1.3, 49.75, -1.6, 48.65, -3, 48.85, -4.75, 48.4, -4.2, 47.8, -2.25, 47.2, -1.2, 46.2, -1.2, 44.6, -1.55, 43.45, -3.8, 43.5, -5.8, 43.65, -8.2, 43.7, -9.3, 42.95, -8.85, 42.1, -8.75, 41.2, -9.05, 40, -9.5, 38.8, -8.85, 38, -8.95, 37, -7.4, 37.15, -6.4, 36.8, -6.1, 36.3, -5.6, 36, -4.4, 36.65, -2.4, 36.75, -0.7, 37.55, 0.2, 38.75, -0.3, 39.45, 0.9, 41, 3.2, 41.9, 3.1, 43.1, 4.8, 43.35, 6, 43.05, 7.5, 43.75, 8.8, 44.4, 10.2, 43.85, 11, 42.5, 12.3, 41.65, 14, 40.75, 15.6, 40, 15.65, 38.3, 16, 37.9, 16.6, 38.45, 17.15, 39, 16.6, 40, 17.25, 40.4, 18.5, 40.1, 18.1, 40.6, 16, 41.45, 14.6, 42.15, 13.6, 43.6, 12.3, 44.5, 12.3, 45.35, 13.7, 45.75, 13.6, 45, 14.5, 45.15, 15.5, 44, 16.4, 43.45, 18.1, 42.6, 19, 41.95, 19.4, 41, 19.5, 40.3, 20, 39.6, 21, 38.6, 21.3, 37.6, 21.7, 36.8, 22.5, 36.4, 23, 36.5, 22.9, 37.6, 23.7, 37.85, 24.05, 38.2, 22.9, 39, 23, 39.4, 22.6, 40.4, 22.9, 40.55, 23.9, 40.7, 24.4, 40.9, 26, 40.75, 26.2, 40.3, 27.5, 40.95, 29, 41.25, 28, 41.95, 27.95, 42.5, 28.05, 43.2, 28.65, 44.15, 29.6, 45.25, 30.2, 45.9, 30.8, 46.4, 31.6, 46.6, 33.5, 46.1],
        // Great Britain
        [-5.7, 50.05, -4.2, 50.35, -3.5, 50.6, -1.9, 50.7, -1.1, 50.8, 0.3, 50.8, 1.4, 51.15, 1.45, 51.4, 0.7, 51.55, 1.6, 52.1, 1.75, 52.65, 1.3, 52.95, 0.3, 52.85, 0.15, 53.5, -0.2, 54.1, -0.4, 54.35, -1.2, 54.65, -1.45, 55.05, -1.8, 55.7, -2.5, 56, -2.5, 56.5, -2, 57.15, -1.8, 57.6, -3.2, 57.7, -3.8, 57.9, -3, 58.6, -5, 58.6, -5.4, 58, -5.75, 57.3, -6, 56.6, -5.6, 56.2, -5, 55.8, -5.05, 55, -4.4, 54.8, -3.3, 54.9, -3.6, 54.5, -3.05, 54.1, -3.05, 53.4, -4.6, 53.3, -4.2, 52.9, -4.15, 52.3, -5.2, 51.85, -4.3, 51.55, -3.2, 51.4, -2.7, 51.5, -3.5, 51.2, -4.5, 51, -5, 50.6],
        // Ireland
        [-6, 55.2, -5.45, 54.6, -6.1, 53.95, -6, 53.3, -6.35, 52.2, -7.5, 52, -8.5, 51.6, -10, 51.6, -9.9, 52.2, -9.5, 52.65, -9, 53.15, -10, 53.5, -9.9, 54.2, -8.6, 54.25, -8.5, 54.9, -7.3, 55.4],
        // Sicily
        [12.35, 38.15, 13.4, 38.25, 15.65, 38.3, 15.2, 37.45, 15.1, 36.65, 14.4, 36.75, 12.4, 37.6],
        // Sardinia
        [8.4, 41, 9.2, 41.25, 9.8, 40.95, 9.65, 39.2, 9.05, 39.1, 8.4, 38.9, 8.4, 39.9, 8.1, 40.6],
        // Corsica
        [9.4, 43.02, 9.55, 42.05, 9.2, 41.37, 8.6, 41.9, 8.6, 42.6],
    ],
    water: [
        // The Baltic with the gulfs of Bothnia and Finland
        [10.2, 54.42, 10.9, 53.95, 12.1, 54.2, 13.4, 54.5, 14.3, 53.95, 16.5, 54.55, 18.6, 54.45, 19.9, 54.85, 21.1, 55.6, 21, 56.5, 22, 57.6, 23.6, 57.1, 24.2, 57.2, 24.3, 58.25, 23.5, 59.0, 24.7, 59.55, 28, 59.5, 30.2, 59.9, 28.8, 60.55, 26.9, 60.35, 25, 60.1, 22.3, 60.35, 21.4, 61, 21.4, 62, 21.15, 63, 22.5, 63.8, 24.2, 64.6, 25.3, 64.95, 24.6, 66.8, 21.8, 66.8, 22, 65.75, 21, 64.7, 20.4, 63.75, 18.7, 63.2, 17.45, 62.4, 17.3, 61.2, 17.3, 60.6, 18.7, 60.3, 19, 59.7, 18.2, 59.2, 16.7, 58.5, 16.5, 57.3, 16, 56.15, 14.4, 55.6, 13.4, 55.35, 12.8, 55.4, 12.75, 55.55, 12.3, 55.25, 12, 54.9, 11.1, 54.65],
    ],
    regions: `
United Kingdom|England|London -0.13 51.51 5, Birmingham -1.90 52.49 4, Manchester -2.24 53.48 4, Leeds -1.55 53.80 3, Newcastle -1.61 54.98 3, Bristol -2.59 51.45 3, Plymouth -4.14 50.38 2, Norwich 1.30 52.63 2, Liverpool -2.98 53.41 3, Southampton -1.40 50.91 2
United Kingdom|Scotland|Glasgow -4.25 55.86 3, Edinburgh -3.19 55.95 3, Aberdeen -2.09 57.15 2, Inverness -4.22 57.48 1, Dundee -2.97 56.46 1
United Kingdom|Wales|Cardiff -3.18 51.48 2, Swansea -3.94 51.62 1, Aberystwyth -4.08 52.42 1, Bangor -4.13 53.23 1
United Kingdom|Northern Ireland|Belfast -5.93 54.60 2, Derry -7.31 54.99 1
Ireland|Ireland|Dublin -6.26 53.35 4, Cork -8.47 51.90 2, Galway -9.05 53.27 1, Limerick -8.63 52.66 1, Sligo -8.47 54.27 1
France|Île-de-France|Paris 2.35 48.86 5, Versailles 2.13 48.80 1
France|Hauts-de-France|Lille 3.06 50.63 3, Amiens 2.30 49.89 1, Calais 1.86 50.95 1
France|Normandy|Rouen 1.10 49.44 2, Caen -0.37 49.18 2, Cherbourg -1.62 49.64 1
France|Brittany|Rennes -1.68 48.11 2, Brest -4.49 48.39 1, Lorient -3.37 47.75 1
France|Pays de la Loire|Nantes -1.55 47.22 3, Le Mans 0.20 48.00 1, Angers -0.55 47.47 1
France|Grand Est|Strasbourg 7.75 48.57 3, Reims 4.03 49.26 2, Metz 6.18 49.12 2, Troyes 4.08 48.30 1
France|Burgundy|Dijon 5.04 47.32 2, Besançon 6.02 47.24 1, Auxerre 3.57 47.80 1
France|Centre|Orléans 1.91 47.90 2, Tours 0.69 47.39 2, Bourges 2.40 47.08 1
France|Nouvelle-Aquitaine|Bordeaux -0.58 44.84 4, Limoges 1.26 45.83 1, Poitiers 0.34 46.58 1, Biarritz -1.56 43.48 1, La Rochelle -1.15 46.16 1
France|Occitanie|Toulouse 1.44 43.60 4, Montpellier 3.88 43.61 3, Perpignan 2.90 42.70 1, Rodez 2.57 44.35 1
France|Auvergne-Rhône-Alpes|Lyon 4.84 45.76 4, Grenoble 5.72 45.19 2, Clermont-Ferrand 3.09 45.78 2, Annecy 6.13 45.90 1
France|Provence|Marseille 5.37 43.30 4, Nice 7.26 43.70 3, Avignon 4.81 43.95 1, Toulon 5.93 43.12 2
France|Corsica|Ajaccio 8.74 41.92 1, Bastia 9.45 42.70 1
Spain|Castile|Madrid -3.70 40.42 5, Valladolid -4.72 41.65 2, Salamanca -5.66 40.97 1, Toledo -4.02 39.86 1, Albacete -1.86 38.99 1, Burgos -3.70 42.34 1
Spain|Catalonia|Barcelona 2.17 41.39 5, Tarragona 1.25 41.12 1, Girona 2.82 41.98 1, Lleida 0.62 41.62 1
Spain|Andalusia|Seville -5.98 37.39 4, Málaga -4.42 36.72 3, Granada -3.60 37.18 2, Córdoba -4.78 37.89 2, Cádiz -6.20 36.53 1, Almería -2.46 36.84 1
Spain|Valencia|Valencia -0.38 39.47 4, Alicante -0.48 38.35 3, Murcia -1.13 37.99 3, Castellón -0.04 39.99 1
Spain|Galicia|A Coruña -8.41 43.36 2, Vigo -8.72 42.24 2, Santiago de Compostela -8.54 42.88 1, Lugo -7.56 43.01 1
Spain|Basque Country|Bilbao -2.93 43.26 3, San Sebastián -1.98 43.32 2, Vitoria -2.67 42.85 1, Pamplona -1.64 42.81 1
Spain|Asturias|Oviedo -5.85 43.36 2, Santander -3.81 43.46 2, León -5.57 42.60 1
Spain|Aragon|Zaragoza -0.88 41.65 3, Huesca -0.41 42.14 1, Teruel -1.11 40.34 1
Spain|Extremadura|Badajoz -6.97 38.88 1, Cáceres -6.37 39.47 1, Mérida ES -6.34 38.92 1
Portugal|Portugal|Lisbon -9.14 38.72 4, Porto -8.61 41.15 3, Faro -7.93 37.02 1, Coimbra -8.43 40.21 1, Braga -8.43 41.55 1, Évora -7.91 38.57 1
Belgium|Belgium|Brussels 4.35 50.85 4, Antwerp 4.40 51.22 3, Ghent 3.72 51.05 2, Liège 5.57 50.63 2, Bruges 3.22 51.21 1
Netherlands|Netherlands|Amsterdam 4.90 52.37 4, Rotterdam 4.48 51.92 4, Utrecht 5.12 52.09 2, Groningen 6.57 53.22 2, Eindhoven 5.47 51.44 2
Luxembourg|Luxembourg|Luxembourg 6.13 49.61 2
Germany|Bavaria|Munich 11.58 48.14 5, Nuremberg 11.08 49.45 3, Regensburg 12.10 49.01 1, Würzburg 9.95 49.79 1, Augsburg 10.90 48.37 2, Passau 13.43 48.57 1
Germany|Baden-Württemberg|Stuttgart 9.18 48.78 4, Karlsruhe 8.40 49.01 2, Freiburg 7.85 47.99 2, Mannheim 8.47 49.49 2, Ulm 9.99 48.40 1
Germany|North Rhine-Westphalia|Cologne 6.96 50.94 4, Düsseldorf 6.77 51.23 4, Dortmund 7.47 51.51 4, Münster 7.63 51.96 2, Bielefeld 8.53 52.02 2
Germany|Hesse|Frankfurt 8.68 50.11 4, Kassel 9.48 51.31 2, Mainz 8.27 49.99 2, Saarbrücken 7.00 49.24 1, Koblenz 7.59 50.36 1
Germany|Lower Saxony|Hanover 9.73 52.38 3, Bremen 8.80 53.08 3, Osnabrück 8.05 52.28 1, Brunswick 10.52 52.27 1, Oldenburg 8.21 53.14 1
Germany|Schleswig-Holstein|Hamburg 9.99 53.55 5, Kiel 10.13 54.32 2, Lübeck 10.69 53.87 1, Flensburg 9.43 54.79 1
Germany|Berlin-Brandenburg|Berlin 13.40 52.52 5, Potsdam 13.06 52.39 2, Cottbus 14.33 51.76 1, Frankfurt (Oder) 14.55 52.34 1
Germany|Saxony|Dresden 13.74 51.05 3, Leipzig 12.37 51.34 3, Chemnitz 12.92 50.83 2
Germany|Thuringia|Erfurt 11.03 50.98 2, Magdeburg 11.63 52.13 2, Halle 11.97 51.48 2, Jena 11.59 50.93 1
Germany|Mecklenburg|Rostock 12.10 54.09 2, Schwerin 11.41 53.63 1, Stralsund 13.08 54.31 1, Neubrandenburg 13.26 53.56 1
Denmark|Denmark|Copenhagen 12.57 55.68 4, Aarhus 10.20 56.16 3, Odense 10.39 55.40 2, Aalborg 9.92 57.05 2, Esbjerg 8.45 55.48 1
Switzerland|Switzerland|Zurich 8.54 47.38 4, Geneva 6.14 46.20 3, Bern 7.45 46.95 2, Lugano 8.95 46.00 1, Basel 7.59 47.56 2, Chur 9.53 46.85 1
Austria|Austria|Vienna 16.37 48.21 4, Graz 15.44 47.07 2, Salzburg 13.04 47.81 2, Innsbruck 11.40 47.27 2, Linz 14.29 48.31 2, Klagenfurt 14.31 46.62 1
Italy|Lombardy|Milan 9.19 45.46 5, Bergamo 9.67 45.70 2, Brescia 10.21 45.54 2, Sondrio 9.87 46.17 1
Italy|Piedmont|Turin 7.69 45.07 4, Genoa 8.93 44.41 3, Aosta 7.32 45.74 1, Cuneo 7.54 44.39 1
Italy|Veneto|Venice 12.32 45.44 3, Verona 10.99 45.44 2, Trieste 13.77 45.65 2, Padua 11.88 45.41 2, Bolzano 11.35 46.50 1
Italy|Emilia-Romagna|Bologna 11.34 44.49 3, Parma 10.33 44.80 2, Rimini 12.57 44.06 1, Ravenna 12.20 44.42 1
Italy|Tuscany|Florence 11.26 43.77 3, Pisa 10.40 43.72 2, Perugia 12.39 43.11 1, Siena 11.33 43.32 1
Italy|Lazio|Rome 12.50 41.90 5, Latina 12.90 41.47 1, Viterbo 12.10 42.42 1
Italy|Marche & Abruzzo|Ancona 13.52 43.62 2, Pescara 14.21 42.46 2, L'Aquila 13.40 42.35 1
Italy|Campania|Naples 14.27 40.85 4, Salerno 14.77 40.68 2, Benevento 14.78 41.13 1
Italy|Apulia|Bari 16.87 41.12 3, Lecce 18.17 40.35 1, Taranto 17.24 40.46 2, Foggia 15.55 41.46 1
Italy|Calabria|Reggio Calabria 15.66 38.11 2, Cosenza 16.25 39.30 1, Catanzaro 16.59 38.91 1, Potenza 15.80 40.64 1
Italy|Sicily|Palermo 13.36 38.12 3, Catania 15.09 37.50 3, Messina 15.55 38.19 2, Trapani 12.55 38.02 1, Syracuse 15.29 37.08 1
Italy|Sardinia|Cagliari 9.11 39.22 2, Sassari 8.56 40.73 1, Olbia 9.50 40.92 1, Nuoro 9.33 40.32 1
Poland|Masovia|Warsaw 21.01 52.23 5, Radom 21.15 51.40 1, Płock 19.71 52.55 1
Poland|Lesser Poland|Kraków 19.94 50.06 4, Katowice 19.02 50.26 4, Rzeszów 22.00 50.04 2, Kielce 20.63 50.87 1
Poland|Greater Poland|Poznań 16.93 52.41 3, Łódź 19.46 51.76 3, Kalisz 18.09 51.76 1
Poland|Pomerania|Gdańsk 18.65 54.35 3, Szczecin 14.55 53.43 2, Bydgoszcz 18.01 53.12 2, Koszalin 16.17 54.19 1
Poland|Lower Silesia|Wrocław 17.04 51.11 3, Opole 17.93 50.67 1, Zielona Góra 15.51 51.94 1
Poland|Eastern Poland|Lublin 22.57 51.25 2, Białystok 23.16 53.13 2, Olsztyn 20.49 53.78 1
Czechia|Czechia|Prague 14.42 50.08 4, Brno 16.61 49.20 3, Ostrava 18.26 49.82 2, Plzeň 13.38 49.75 1, Liberec 15.06 50.77 1
Slovakia|Slovakia|Bratislava 17.11 48.15 3, Košice 21.26 48.72 2, Žilina 18.74 49.22 1, Banská Bystrica 19.15 48.74 1
Hungary|Hungary|Budapest 19.04 47.50 5, Debrecen 21.63 47.53 2, Szeged 20.15 46.25 2, Pécs 18.23 46.07 1, Győr 17.64 47.69 1, Miskolc 20.78 48.10 1
Slovenia|Slovenia|Ljubljana 14.51 46.06 2, Maribor 15.65 46.55 1, Koper 13.73 45.55 1
Croatia|Croatia|Zagreb 15.98 45.81 3, Split 16.44 43.51 2, Rijeka 14.44 45.33 1, Dubrovnik 18.09 42.65 1, Osijek 18.69 45.55 1, Zadar 15.23 44.12 1
Bosnia and Herzegovina|Bosnia and Herzegovina|Sarajevo 18.41 43.86 2, Banja Luka 17.19 44.77 1, Mostar 17.81 43.34 1, Tuzla 18.67 44.54 1
Serbia|Serbia|Belgrade 20.46 44.79 4, Novi Sad 19.84 45.25 2, Niš 21.90 43.32 2, Kragujevac 20.91 44.01 1
Montenegro|Montenegro|Podgorica 19.26 42.44 1, Bar 19.10 42.09 1
Kosovo|Kosovo|Pristina 21.17 42.66 1, Prizren 20.74 42.21 1
Albania|Albania|Tirana 19.82 41.33 2, Vlorë 19.49 40.47 1, Shkodër 19.51 42.07 1
North Macedonia|North Macedonia|Skopje 21.43 42.00 2, Bitola 21.33 41.03 1
Greece|Greece|Athens 23.73 37.98 5, Thessaloniki 22.94 40.64 3, Patras 21.73 38.25 2, Ioannina 20.85 39.66 1, Larissa 22.42 39.64 1, Kalamata 22.11 37.04 1, Alexandroupoli 25.87 40.85 1
Bulgaria|Bulgaria|Sofia 23.32 42.70 4, Plovdiv 24.75 42.14 2, Varna 27.91 43.21 2, Burgas 27.47 42.50 2, Ruse 25.97 43.85 1
Romania|Romania|Bucharest 26.10 44.43 4, Cluj-Napoca 23.59 46.77 2, Timișoara 21.23 45.75 2, Iași 27.60 47.16 2, Constanța 28.63 44.18 2, Brașov 25.60 45.66 2, Craiova 23.80 44.32 1
Moldova|Moldova|Chișinău 28.86 47.01 2, Bălți 27.93 47.76 1
Ukraine|Western Ukraine|Lviv 24.03 49.84 3, Rivne 26.25 50.62 1, Chernivtsi 25.94 48.29 1, Ternopil 25.59 49.55 1, Uzhhorod 22.29 48.62 1
Ukraine|Central Ukraine|Kyiv 30.52 50.45 5, Vinnytsia 28.47 49.23 2, Zhytomyr 28.66 50.25 1, Cherkasy 32.06 49.44 2, Chernihiv 31.29 51.49 1
Ukraine|Southern Ukraine|Odesa 30.72 46.48 3, Mykolaiv 31.99 46.98 2, Kropyvnytskyi 32.26 48.51 1
Belarus|Belarus|Minsk 27.56 53.90 4, Brest BY 23.69 52.10 1, Grodno 23.83 53.68 1, Vitebsk 30.20 55.19 1, Gomel 30.98 52.44 2, Mogilev 30.33 53.90 1
Lithuania|Lithuania|Vilnius 25.28 54.69 3, Kaunas 23.90 54.90 2, Klaipėda 21.20 55.70 1, Šiauliai 23.32 55.93 1
Latvia|Latvia|Riga 24.11 56.95 3, Daugavpils 26.54 55.87 1, Liepāja 21.05 56.51 1, Valmiera 25.43 57.54 1
Estonia|Estonia|Tallinn 24.75 59.40 2, Tartu 26.72 58.38 1, Pärnu 24.55 58.42 1, Narva 28.19 59.38 1
Finland|Southern Finland|Helsinki 24.94 60.20 4, Turku 22.30 60.48 2, Lappeenranta 28.19 61.06 1, Tampere 23.76 61.50 2
Finland|Northern Finland|Oulu 25.55 65.01 2, Kuopio 27.68 62.89 1, Vaasa 21.70 63.10 1, Jyväskylä 25.73 62.24 1, Kajaani 27.73 64.23 1
Sweden|Southern Sweden|Malmö 13.05 55.62 3, Gothenburg 11.97 57.71 3, Jönköping 14.16 57.78 1, Kalmar 16.30 56.66 1, Växjö 14.81 56.88 1
Sweden|Central Sweden|Stockholm 18.07 59.33 4, Uppsala 17.64 59.86 2, Karlstad 13.50 59.38 1, Örebro 15.21 59.27 1, Gävle 17.10 60.67 1
Sweden|Northern Sweden|Sundsvall 17.20 62.39 1, Umeå 20.20 63.83 1, Luleå 22.05 65.60 1, Östersund 14.64 63.18 1
Norway|Southern Norway|Oslo 10.75 59.91 4, Kristiansand 7.99 58.15 1, Lillehammer 10.47 61.12 1, Drammen 10.20 59.74 1
Norway|Western Norway|Bergen 5.32 60.39 2, Stavanger 5.73 58.97 2, Ålesund 6.15 62.47 1, Haugesund 5.27 59.41 1
Norway|Central Norway|Trondheim 10.40 63.43 2, Røros 11.39 62.57 1, Mosjøen 13.19 65.84 1, Namsos 11.50 64.47 1
`,
};
