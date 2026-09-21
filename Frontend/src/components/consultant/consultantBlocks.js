// Block catalogue for the IMAGE_CONSULTANT page builder (admin) and its renderer (customer app).
// `data` shapes must stay in sync with sanitizeBlock() in
// Backend/controllers/adminControllers/consultantPageController.js — that function is what
// actually decides what gets saved.

export const BLOCK_TYPES = [
  { type: 'banner', label: 'Banner', hint: 'Hero image(s) with title', defaults: { images: [], title: '', subtitle: '' } },
  { type: 'heading', label: 'Heading', hint: 'Section title', defaults: { text: 'New heading', align: 'left' } },
  { type: 'text', label: 'Text', hint: 'Paragraph', defaults: { text: '' } },
  { type: 'image', label: 'Image', hint: 'Single picture + caption', defaults: { url: '', caption: '' } },
  { type: 'gallery', label: 'Gallery', hint: 'Multiple pictures', defaults: { title: '', images: [] } },
  { type: 'video', label: 'Video', hint: 'YouTube or video link', defaults: { url: '', title: '' } },
  { type: 'set_price', label: 'Complete Set Offer', hint: 'Set price card', defaults: { ctaLabel: 'Select complete set' } },
  { type: 'products', label: 'Products Grid', hint: 'Individual products', defaults: { title: 'Choose individual pieces', subtitle: '', columns: 2 } },
  { type: 'features', label: 'Highlights', hint: 'Bullet list', defaults: { title: 'Why choose us', items: [] } },
  { type: 'faq', label: 'FAQ', hint: 'Questions & answers', defaults: { title: 'Frequently asked questions', items: [] } },
  { type: 'spacer', label: 'Spacer', hint: 'Empty gap', defaults: { height: 16 } }
];

export const blockMeta = (type) => BLOCK_TYPES.find((b) => b.type === type);

export const newBlock = (type) => ({
  id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  type,
  enabled: true,
  data: JSON.parse(JSON.stringify(blockMeta(type)?.defaults || {}))
});

// What a category shows before the admin has built anything: the big picture (+ set price when
// there is one — the block hides itself when there is neither a price nor any image), then the
// products as option tiles beneath it. Fixed ids so React keeps the same elements between renders.
export const defaultBlocks = () => [
  { ...newBlock('set_price'), id: 'default_set_price' },
  { ...newBlock('products'), id: 'default_products' }
];
