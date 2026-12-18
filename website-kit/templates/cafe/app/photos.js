/* Cafe photos live in /public/photos. `pos` is the CSS object-position focal point used when a slot crops.
   The photos shipped here are placeholders: replace the files (same names) or edit the entries below with the owner's own photography.
   Use real photos of the real food and space. Do not use stock photos of other places. */
const p = (file, w, h, alt, extra = {}) => ({ src: `/photos/${file}.webp`, w, h, alt, ...extra });

export const photos = {
  hero: p('spread-hero', 1536, 1024, 'A spread of fresh dishes on the table', { pos: '50% 50%' }),
  dish: p('momos-platter', 1050, 1400, 'A plate of steamed momos with dipping sauces'),
  rooftop: p('interior-warm', 953, 941, 'The warm dining area with soft lighting', { pos: '50% 40%' }),
  nook: p('chai-glass', 420, 420, 'A glass of masala chai'),
  interior: p('menu-tea-coffee', 900, 900, 'Cups of chai and coffee on a wooden table'),
  stairs: p('menu-rolls', 900, 900, 'A freshly made roll with onions and lime'),
  mural: p('menu-kebabs', 900, 900, 'Grilled kebabs with onions and lime'),
  cake: p('momos-steamer', 1050, 1400, 'Fresh momos steaming in the kitchen'),
  celebrate: p('spread-hero', 1536, 1024, 'A table laid for friends and family', { pos: '30% 50%' }),
  entrance: p('interior-warm', 953, 941, 'Inside the cafe', { pos: '50% 60%' }),
};

/* Everything shown in the scrolling gallery, in display order. */
export const gallery = [
  p('momos-steamer', 1050, 1400, 'Fresh momos steaming in the kitchen'),
  p('menu-tea-coffee', 900, 900, 'Cups of chai and coffee on a wooden table'),
  p('momos-platter', 1050, 1400, 'A plate of steamed momos with dipping sauces'),
  p('interior-warm', 953, 941, 'The warm dining area with soft lighting'),
  p('menu-kebabs', 900, 900, 'Grilled kebabs with onions and lime'),
  p('chai-glass', 420, 420, 'A glass of masala chai'),
  p('spread-hero', 1536, 1024, 'A spread of fresh dishes on the table'),
  p('menu-rolls', 900, 900, 'A freshly made roll with onions and lime'),
];
