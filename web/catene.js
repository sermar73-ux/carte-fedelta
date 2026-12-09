// Catene di negozi conosciute: nome, carta fedeltà, paese, categoria, colore della tessera
// e i nomi con cui compaiono sulla mappa (OpenStreetMap). "m" sono espressioni regolari
// applicate al nome del negozio ridotto a minuscole senza accenti né spazi.
// I colori servono solo a riconoscere la tessera a colpo d'occhio: non sono loghi.
window.CATEGORIE = [
  { id: 'super',  nome: 'Supermercati',          icona: '🛒' },
  { id: 'casa',   nome: 'Drogheria e bellezza',  icona: '🧴' },
  { id: 'salute', nome: 'Farmacie e salute',     icona: '💊' },
  { id: 'brico',  nome: 'Casa e bricolage',      icona: '🔨' },
  { id: 'elettr', nome: 'Elettronica',           icona: '🔌' },
  { id: 'moda',   nome: 'Abbigliamento e sport', icona: '👟' },
  { id: 'animali',nome: 'Animali',               icona: '🐾' },
  { id: 'auto',   nome: 'Carburante e auto',     icona: '⛽' },
  { id: 'altro',  nome: 'Altro',                 icona: '🏷️' }
];

window.CATENE = [
  // ——— Supermercati Italia ———
  { id: 'esselunga', nome: 'Esselunga', carta: 'Fidaty', paesi: ['IT'], cat: 'super', colore: '#1B3F94', m: ['^esselunga', '^laesse'] },
  { id: 'conad', nome: 'Conad', carta: 'Carta Insieme', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['conad', '^saporidintorni'] },
  { id: 'coop-it', nome: 'Coop', carta: 'Carta Socio Coop', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['^coop', '^ipercoop', '^incoop', '^superstorecoop'] },
  { id: 'carrefour', nome: 'Carrefour', carta: 'Carta Payback', paesi: ['IT'], cat: 'super', colore: '#004E9F', m: ['^carrefour'] },
  { id: 'lidl', nome: 'Lidl', carta: 'Lidl Plus', paesi: ['IT', 'CH'], cat: 'super', colore: '#0050AA', testo: '#FFF000', m: ['^lidl'] },
  { id: 'pam', nome: 'Pam Panorama', carta: 'Per Te', paesi: ['IT'], cat: 'super', colore: '#D7141A', m: ['^pam', '^panorama'] },
  { id: 'despar', nome: 'Despar / Interspar', carta: 'Carta Fedeltà Despar', paesi: ['IT'], cat: 'super', colore: '#00703C', m: ['^despar', '^eurospar', '^interspar'] },
  { id: 'famila', nome: 'Famila', carta: 'Carta Famila', paesi: ['IT'], cat: 'super', colore: '#E3051B', m: ['^famila', '^superfamila'] },
  { id: 'bennet', nome: 'Bennet', carta: 'Carta Bennet', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['^bennet'] },
  { id: 'iper', nome: 'Iper La grande i', carta: 'Carta Iper', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['^iper$', '^iperlagrandei', '^lagrandei'] },
  { id: 'iperal', nome: 'Iperal', carta: 'Carta Iperal', paesi: ['IT'], cat: 'super', colore: '#D6001C', m: ['^iperal'] },
  { id: 'tigros', nome: 'Tigros', carta: 'Carta Tigros', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['^tigros'] },
  { id: 'unes', nome: 'Unes / U2', carta: 'Carta Unes', paesi: ['IT'], cat: 'super', colore: '#D40F14', m: ['^unes', '^u2'] },
  { id: 'gigante', nome: 'Il Gigante', carta: 'Carta Il Gigante', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['gigante'] },
  { id: 'crai', nome: 'Crai', carta: 'Carta Crai', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['^crai'] },
  { id: 'sigma', nome: 'Sigma', carta: 'Carta Sigma', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['^sigma'] },
  { id: 'deco', nome: 'Decò', carta: 'Carta Decò', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['^deco'] },
  { id: 'penny', nome: 'Penny', carta: 'Penny App', paesi: ['IT'], cat: 'super', colore: '#CD1414', m: ['^penny'] },
  { id: 'md', nome: 'MD', carta: 'Carta MD', paesi: ['IT'], cat: 'super', colore: '#FFD200', testo: '#C8102E', m: ['^md$', '^mddiscount'] },
  { id: 'eurospin', nome: 'Eurospin', carta: 'App Eurospin', paesi: ['IT'], cat: 'super', colore: '#003D8F', m: ['^eurospin'] },
  { id: 'aldi-it', nome: 'Aldi', carta: 'Aldi App', paesi: ['IT'], cat: 'super', colore: '#00005F', m: ['^aldi'] },
  { id: 'naturasi', nome: 'NaturaSì', carta: 'Carta Vantaggi', paesi: ['IT'], cat: 'super', colore: '#7AB800', m: ['^naturasi'] },
  { id: 'a-o', nome: 'A&O', carta: 'Carta A&O', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['^ao$', '^aeo$', '^aundo'] },
  { id: 'todis', nome: 'Todis', carta: 'Carta Todis', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['^todis'] },
  { id: 'tosano', nome: 'Tosano', carta: 'Carta Tosano', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['tosano'] },
  { id: 'basko', nome: 'Basko', carta: 'Carta Basko', paesi: ['IT'], cat: 'super', colore: '#E30613', m: ['^basko'] },
  { id: 'galassia', nome: 'Galassia / Mercatò', carta: 'Carta Fedeltà', paesi: ['IT'], cat: 'super', colore: '#E2001A', m: ['^galassia', '^mercato'] },

  // ——— Supermercati Svizzera ———
  { id: 'migros', nome: 'Migros', carta: 'Cumulus', paesi: ['CH'], cat: 'super', colore: '#FF6600', m: ['^migros', '^migrolino', '^sportxx', '^melectronics', '^doitgarden', '^micasa'] },
  { id: 'coop-ch', nome: 'Coop', carta: 'Supercard', paesi: ['CH'], cat: 'super', colore: '#E2001A', m: ['^coop', '^interdiscount', '^fust', '^jumbo'] },
  { id: 'manor', nome: 'Manor', carta: 'Manor MyOne', paesi: ['CH'], cat: 'super', colore: '#E30613', m: ['^manor'] },
  { id: 'volg', nome: 'Volg', carta: 'Carta Volg', paesi: ['CH'], cat: 'super', colore: '#E2001A', m: ['^volg'] },
  { id: 'spar-ch', nome: 'Spar', carta: 'Carta Spar', paesi: ['CH'], cat: 'super', colore: '#00703C', m: ['^spar', '^eurospar'] },
  { id: 'aldi-ch', nome: 'Aldi Suisse', carta: 'Aldi App', paesi: ['CH'], cat: 'super', colore: '#00005F', m: ['^aldi'] },
  { id: 'globus', nome: 'Globus', carta: 'Globus Card', paesi: ['CH'], cat: 'super', colore: '#111111', m: ['^globus'] },
  { id: 'landi', nome: 'Landi', carta: 'Carta Landi', paesi: ['CH'], cat: 'brico', colore: '#E2001A', m: ['^landi'] },
  { id: 'avec', nome: 'Avec', carta: 'Carta Avec', paesi: ['CH'], cat: 'super', colore: '#E4002B', m: ['^avec'] },

  // ——— Drogheria e bellezza ———
  { id: 'acquaesapone', nome: 'Acqua & Sapone', carta: 'Carta Acqua & Sapone', paesi: ['IT'], cat: 'casa', colore: '#0072BC', m: ['acquaesapone', 'acquasapone'] },
  { id: 'tigota', nome: 'Tigotà', carta: 'Carta Tigotà', paesi: ['IT'], cat: 'casa', colore: '#E6007E', m: ['^tigota'] },
  { id: 'dm', nome: 'dm', carta: 'Payback / dm App', paesi: ['IT', 'CH'], cat: 'casa', colore: '#002878', m: ['^dm$', '^dmdrogerie'] },
  { id: 'muller', nome: 'Müller', carta: 'Müller Card', paesi: ['CH'], cat: 'casa', colore: '#F37021', m: ['^muller', '^mueller'] },
  { id: 'douglas', nome: 'Douglas', carta: 'Beauty Card', paesi: ['IT', 'CH'], cat: 'casa', colore: '#9BDCD2', testo: '#000000', m: ['^douglas'] },
  { id: 'sephora', nome: 'Sephora', carta: 'Sephora Card', paesi: ['IT', 'CH'], cat: 'casa', colore: '#000000', m: ['^sephora'] },
  { id: 'kiko', nome: 'Kiko', carta: 'Kiko Rewards', paesi: ['IT', 'CH'], cat: 'casa', colore: '#000000', m: ['^kiko'] },

  // ——— Farmacie ———
  { id: 'amavita', nome: 'Amavita', carta: 'Carta Amavita', paesi: ['CH'], cat: 'salute', colore: '#00915A', m: ['^amavita'] },
  { id: 'sunstore', nome: 'Sun Store', carta: 'Carta Sun Store', paesi: ['CH'], cat: 'salute', colore: '#F7A600', testo: '#000000', m: ['^sunstore'] },
  { id: 'coopvitality', nome: 'Coop Vitality', carta: 'Supercard', paesi: ['CH'], cat: 'salute', colore: '#00A3E0', m: ['^coopvitality'] },

  // ——— Casa e bricolage ———
  { id: 'ikea', nome: 'IKEA', carta: 'IKEA Family', paesi: ['IT', 'CH'], cat: 'brico', colore: '#0058A3', testo: '#FFDB00', m: ['^ikea'] },
  { id: 'leroymerlin', nome: 'Leroy Merlin', carta: 'Carta Idea Più', paesi: ['IT'], cat: 'brico', colore: '#78BE20', m: ['^leroymerlin'] },
  { id: 'obi', nome: 'OBI', carta: 'OBI Card', paesi: ['IT', 'CH'], cat: 'brico', colore: '#FF7E00', m: ['^obi$', '^obibau'] },
  { id: 'bricocenter', nome: 'Bricocenter', carta: 'Carta Bricocenter', paesi: ['IT'], cat: 'brico', colore: '#E30613', m: ['^bricocenter'] },
  { id: 'bricoman', nome: 'Bricoman', carta: 'Carta Bricoman', paesi: ['IT'], cat: 'brico', colore: '#FFD100', testo: '#000000', m: ['^bricoman'] },
  { id: 'hornbach', nome: 'Hornbach', carta: 'Hornbach Card', paesi: ['CH'], cat: 'brico', colore: '#F7941D', m: ['^hornbach'] },
  { id: 'bauhaus', nome: 'Bauhaus', carta: 'Bauhaus Card', paesi: ['CH'], cat: 'brico', colore: '#E30613', m: ['^bauhaus'] },
  { id: 'jysk', nome: 'JYSK', carta: 'JYSK Club', paesi: ['IT', 'CH'], cat: 'brico', colore: '#143C8A', m: ['^jysk'] },

  // ——— Elettronica ———
  { id: 'mediaworld', nome: 'MediaWorld', carta: 'Carta MediaWorld Club', paesi: ['IT'], cat: 'elettr', colore: '#DF0000', m: ['^mediaworld'] },
  { id: 'mediamarkt', nome: 'MediaMarkt', carta: 'myMediaMarkt', paesi: ['CH'], cat: 'elettr', colore: '#DF0000', m: ['^mediamarkt'] },
  { id: 'unieuro', nome: 'Unieuro', carta: 'Unieuro Club', paesi: ['IT'], cat: 'elettr', colore: '#F28C00', m: ['^unieuro'] },
  { id: 'euronics', nome: 'Euronics', carta: 'Carta Euronics', paesi: ['IT'], cat: 'elettr', colore: '#003F87', m: ['^euronics'] },
  { id: 'expert', nome: 'Expert', carta: 'Carta Expert', paesi: ['IT'], cat: 'elettr', colore: '#E30613', m: ['^expert'] },

  // ——— Abbigliamento e sport ———
  { id: 'decathlon', nome: 'Decathlon', carta: 'Decathlon Card', paesi: ['IT', 'CH'], cat: 'moda', colore: '#0082C3', m: ['^decathlon'] },
  { id: 'ochsner', nome: 'Ochsner Sport', carta: 'Ochsner Club', paesi: ['CH'], cat: 'moda', colore: '#E30613', m: ['^ochsner'] },
  { id: 'ovs', nome: 'OVS', carta: 'OVS Card', paesi: ['IT', 'CH'], cat: 'moda', colore: '#1D1D1B', m: ['^ovs'] },
  { id: 'hm', nome: 'H&M', carta: 'H&M Member', paesi: ['IT', 'CH'], cat: 'moda', colore: '#E50010', m: ['^hm$', '^handm', '^hennesmauritz'] },
  { id: 'calzedonia', nome: 'Calzedonia / Intimissimi', carta: 'Carta Fedeltà', paesi: ['IT', 'CH'], cat: 'moda', colore: '#000000', m: ['^calzedonia', '^intimissimi', '^tezenis'] },

  // ——— Animali ———
  { id: 'arcaplanet', nome: 'Arcaplanet', carta: 'Carta Arcaplanet', paesi: ['IT'], cat: 'animali', colore: '#E2007A', m: ['^arcaplanet'] },
  { id: 'maxizoo', nome: 'Maxi Zoo / Fressnapf', carta: 'Friends Card', paesi: ['IT', 'CH'], cat: 'animali', colore: '#00843D', m: ['^maxizoo', '^fressnapf'] },
  { id: 'qualipet', nome: 'Qualipet', carta: 'Qualipet Card', paesi: ['CH'], cat: 'animali', colore: '#E30613', m: ['^qualipet'] },
  { id: 'isola', nome: "L'isola dei Tesori", carta: 'Carta Fedeltà', paesi: ['IT'], cat: 'animali', colore: '#00A0DF', m: ['isoladeitesori'] },

  // ——— Carburante ———
  { id: 'eni', nome: 'Eni / Enilive', carta: 'Enilive App', paesi: ['IT', 'CH'], cat: 'auto', colore: '#FFD100', testo: '#000000', m: ['^eni$', '^enilive', '^agip'] },
  { id: 'q8', nome: 'Q8', carta: 'Star Q8', paesi: ['IT'], cat: 'auto', colore: '#1B3F94', m: ['^q8'] },
  { id: 'ip', nome: 'IP', carta: 'IPlus', paesi: ['IT'], cat: 'auto', colore: '#004B93', m: ['^ip$', '^ipitaliana'] },
  { id: 'tamoil', nome: 'Tamoil', carta: 'Carta Tamoil', paesi: ['IT', 'CH'], cat: 'auto', colore: '#E30613', m: ['^tamoil'] },
  { id: 'migrol', nome: 'Migrol', carta: 'Cumulus', paesi: ['CH'], cat: 'auto', colore: '#FF6600', m: ['^migrol$', '^migrolservice'] },
  { id: 'avia', nome: 'Avia', carta: 'Carta Avia', paesi: ['CH'], cat: 'auto', colore: '#E30613', m: ['^avia'] }
];

// Catene con il logo nella cartella loghi/ (da Wikimedia Commons, immagini libere)
const LOGHI = {'aldi-ch': 1, 'aldi-it': 1, 'amavita': 1, 'avia': 1, 'basko': 1, 'bauhaus': 1, 'bennet': 1, 'bricoman': 1, 'calzedonia': 1, 'conad': 1, 'coop-ch': 1, 'coop-it': 1, 'coopvitality': 1, 'crai': 1, 'decathlon': 1, 'despar': 1, 'dm': 1, 'douglas': 1, 'eni': 1, 'esselunga': 1, 'euronics': 1, 'eurospin': 1, 'expert': 1, 'famila': 1, 'globus': 1, 'hm': 1, 'hornbach': 1, 'ikea': 1, 'ip': 1, 'iper': 1, 'iperal': 1, 'jysk': 1, 'kiko': 1, 'landi': 1, 'leroymerlin': 1, 'lidl': 1, 'manor': 1, 'md': 1, 'mediamarkt': 1, 'mediaworld': 1, 'migrol': 1, 'migros': 1, 'muller': 1, 'naturasi': 1, 'obi': 1, 'ochsner': 1, 'ovs': 1, 'penny': 1, 'q8': 1, 'qualipet': 1, 'sephora': 1, 'spar-ch': 1, 'tamoil': 1, 'todis': 1, 'tosano': 1, 'unieuro': 1, 'volg': 1};
