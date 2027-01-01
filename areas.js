/* Domaines proposés : [id, nom, stations, sud, ouest, nord, est] */
(function (root) {
'use strict';
const L = {
  'Alpes françaises': [
    ['pds', 'Portes du Soleil', 'Avoriaz, Morzine, Les Gets, Châtel, Morgins, Champéry', 46.12, 6.52, 46.36, 6.96],
    ['3v', 'Les 3 Vallées', 'Courchevel, Méribel, Les Menuires, Val Thorens, Orelle', 45.19, 6.42, 45.47, 6.72],
    ['paradiski', 'Paradiski', 'La Plagne, Les Arcs, Peisey-Vallandry, Champagny', 45.44, 6.58, 45.63, 6.92],
    ['tignes', 'Tignes – Val d’Isère', 'Tignes, Val d’Isère, Le Fornet', 45.37, 6.83, 45.52, 7.1],
    ['grandmassif', 'Grand Massif', 'Flaine, Samoëns, Morillon, Les Carroz, Sixt', 45.96, 6.58, 46.11, 6.82],
    ['chamonix', 'Vallée de Chamonix', 'Chamonix, Les Houches, Argentière, Le Tour, Vallorcine', 45.84, 6.75, 46.06, 7],
    ['evasion', 'Évasion Mont-Blanc', 'Megève, Saint-Gervais, Les Contamines, Combloux, La Giettaz', 45.74, 6.48, 45.93, 6.76],
    ['aravis', 'Les Aravis', 'La Clusaz, Le Grand-Bornand, Manigod', 45.83, 6.33, 45.99, 6.52],
    ['diamant', 'Espace Diamant', 'Les Saisies, Notre-Dame-de-Bellecombe, Praz-sur-Arly, Crest-Voland', 45.72, 6.46, 45.86, 6.65],
    ['larosiere', 'Espace San Bernardo', 'La Rosière, La Thuile', 45.6, 6.81, 45.74, 7.02],
    ['valmorel', 'Le Grand Domaine', 'Valmorel, Saint-François-Longchamp', 45.38, 6.31, 45.52, 6.5],
    ['sybelles', 'Les Sybelles', 'Le Corbier, La Toussuire, Saint-Sorlin, Saint-Jean-d’Arves', 45.15, 6.15, 45.32, 6.36],
    ['valloire', 'Galibier Thabor', 'Valloire, Valmeinier', 45.1, 6.38, 45.23, 6.53],
    ['valcenis', 'Val Cenis', 'Lanslebourg, Lanslevillard, Termignon', 45.22, 6.78, 45.33, 6.98],
    ['7laux', 'Les 7 Laux', 'Prapoutel, Pipay, Le Pleynet', 45.21, 5.94, 45.31, 6.09],
    ['chamrousse', 'Chamrousse', 'Recoin, Roche Béranger', 45.08, 5.82, 45.17, 5.93],
    ['vercors', 'Villard-de-Lans – Corrençon', 'Villard-de-Lans, Corrençon-en-Vercors', 45, 5.46, 45.1, 5.62],
    ['alpedhuez', 'Alpe d’Huez', 'Alpe d’Huez, Vaujany, Oz, Auris, Villard-Reculas', 45.03, 5.98, 45.18, 6.17],
    ['2alpes', 'Les 2 Alpes – La Grave', 'Les 2 Alpes, Venosc, La Grave', 44.95, 6.07, 45.07, 6.33],
    ['serreche', 'Serre Chevalier', 'Briançon, Chantemerle, Villeneuve, Le Monêtier', 44.86, 6.43, 45, 6.69],
    ['vialattea', 'Montgenèvre – Voie lactée', 'Montgenèvre, Clavière, Sestrières, Sauze d’Oulx', 44.9, 6.68, 45.06, 6.95],
    ['foretblanche', 'La Forêt Blanche', 'Vars, Risoul', 44.53, 6.59, 44.66, 6.75],
    ['praloup', 'Espace Lumière', 'Pra Loup, La Foux d’Allos', 44.25, 6.52, 44.41, 6.67]
  ],
  'Vosges et Jura': [
    ['vosges', 'Hautes-Vosges', 'La Bresse-Hohneck, Gérardmer', 47.97, 6.8, 48.1, 7.06],
    ['markstein', 'Le Markstein – Grand Ballon', 'Le Markstein, Le Grand Ballon, Kruth', 47.86, 6.93, 47.97, 7.13],
    ['ballon', 'Ballon d’Alsace', 'Ballon d’Alsace', 47.79, 6.78, 47.86, 6.9],
    ['lacblanc', 'Lac Blanc', 'Orbey, Lac Blanc', 48.09, 7.03, 48.17, 7.15],
    ['champdufeu', 'Champ du Feu', 'La Serva', 48.36, 7.2, 48.44, 7.32],
    ['metabief', 'Métabief', 'Métabief, Mont d’Or, Piquemiette', 46.71, 6.28, 46.8, 6.42],
    ['rousses', 'Les Rousses – La Dôle', 'Les Rousses, Lamoura, La Dôle, Saint-Cergue', 46.37, 5.94, 46.53, 6.17],
    ['montsjura', 'Monts-Jura', 'Lélex, Crozet, Mijoux, La Faucille', 46.25, 5.88, 46.39, 6.05]
  ],
  'Valais et Vaud': [
    ['4v', '4 Vallées', 'Verbier, Nendaz, Veysonnaz, Thyon, La Tzoumaz, Bruson', 46.03, 7.16, 46.21, 7.41],
    ['zermatt', 'Zermatt – Cervinia', 'Zermatt, Breuil-Cervinia, Valtournenche', 45.85, 7.58, 46.05, 7.84],
    ['saas', 'Vallée de Saas', 'Saas-Fee, Saas-Grund, Saas-Almagell', 46.04, 7.86, 46.17, 8.02],
    ['crans', 'Crans-Montana', 'Crans-Montana, Aminona', 46.28, 7.4, 46.39, 7.56],
    ['anniviers', 'Val d’Anniviers', 'Grimentz, Zinal, Saint-Luc, Chandolin, Vercorin', 46.1, 7.5, 46.28, 7.7],
    ['aletsch', 'Aletsch Arena', 'Riederalp, Bettmeralp, Fiesch-Eggishorn', 46.35, 7.97, 46.45, 8.16],
    ['villars', 'Villars – Gryon – Les Diablerets', 'Villars, Gryon, Les Diablerets, Glacier 3000', 46.24, 7.02, 46.39, 7.25],
    ['leysin', 'Leysin – Les Mosses', 'Leysin, Les Mosses, La Lécherette', 46.32, 6.97, 46.43, 7.13],
    ['gstaad', 'Gstaad', 'Gstaad, Saanen, Schönried, Zweisimmen, Rougemont, Château-d’Œx', 46.38, 7.11, 46.6, 7.42]
  ],
  'Oberland bernois et Suisse centrale': [
    ['jungfrau', 'Région de la Jungfrau', 'Grindelwald, Wengen, Mürren', 46.53, 7.83, 46.69, 8.11],
    ['adelboden', 'Adelboden – Lenk', 'Adelboden, Lenk', 46.42, 7.39, 46.53, 7.62],
    ['hasliberg', 'Meiringen – Hasliberg', 'Meiringen, Hasliberg', 46.7, 8.15, 46.79, 8.3],
    ['engelberg', 'Engelberg – Titlis', 'Engelberg', 46.76, 8.33, 46.86, 8.47],
    ['andermatt', 'Andermatt – Sedrun – Disentis', 'Andermatt, Sedrun, Disentis', 46.59, 8.52, 46.76, 8.9],
    ['flumserberg', 'Flumserberg', 'Flumserberg', 47.04, 9.2, 47.13, 9.33]
  ],
  'Grisons': [
    ['laax', 'Flims – Laax – Falera', 'Flims, Laax, Falera', 46.78, 9.13, 46.92, 9.33],
    ['arosa', 'Arosa – Lenzerheide', 'Arosa, Lenzerheide, Churwalden', 46.68, 9.49, 46.84, 9.74],
    ['davos', 'Davos – Klosters', 'Davos, Klosters', 46.71, 9.72, 46.93, 9.94],
    ['engadine', 'Haute-Engadine', 'Saint-Moritz, Corvatsch, Pontresina, Diavolezza', 46.36, 9.72, 46.55, 10.03],
    ['savognin', 'Savognin', 'Savognin', 46.54, 9.5, 46.63, 9.63],
    ['scuol', 'Scuol – Motta Naluns', 'Scuol, Ftan, Sent', 46.78, 10.21, 46.88, 10.33],
    ['samnaun', 'Samnaun – Ischgl', 'Samnaun, Ischgl', 46.92, 10.24, 47.04, 10.42]
  ]
};
const list = [];
for (const [region, rows] of Object.entries(L)) for (const [id, name, sub, s, w, n, e] of rows) list.push({ id, name, sub, region, box: { s, w, n, e } });
/* Services des pistes, publiés par les stations. [stations, numéro affiché]. Relire chaque hiver. */
const rescue = {
  date: '31 décembre 2026',
  pds: [
    [['Avoriaz', 'Montriond'], '+33 4 50 74 11 13'],
    [['Morzine'], '+33 4 50 79 84 55'],
    [['Les Gets'], '+33 4 50 79 72 22'],
    [['Châtel', 'La Chapelle-d’Abondance'], '+33 4 50 73 35 99'],
    [['Champéry', 'Les Crosets', 'Champoussin', 'Morgins'], '+41 24 479 10 55']
  ]
};
/* page officielle des ouvertures en direct */
const live = { pds: 'https://www.portesdusoleil.com/en-hiver/pistes-et-remontees-mecaniques/' };
root.Areas = { rescue, live, list, get: id => list.find(a => a.id === id) };
if (typeof module !== 'undefined') module.exports = root.Areas;
})(typeof window !== 'undefined' ? window : globalThis);
