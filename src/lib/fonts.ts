export interface AppFontOption {
  id: string;
  label: string;
  familyCss: string;
  googleSpec: string;
  category: 'Modern' | 'Classic Serif' | 'Handwritten' | 'Display' | 'Mono';
  sample: string;
}

/**
 * 20 curated best-ever UI fonts including elegant handwritten/script styles.
 * Applied strictly to the app interface (never modifies uploaded content styling).
 */
export const APP_FONTS: AppFontOption[] = [
  // Modern Sans (6)
  { id: 'dm-sans', label: 'DM Sans (Default)', familyCss: "'DM Sans', system-ui, sans-serif", googleSpec: 'DM+Sans:wght@400;500;600;700', category: 'Modern', sample: 'Grace & Peace Daily' },
  { id: 'plus-jakarta', label: 'Plus Jakarta Sans', familyCss: "'Plus Jakarta Sans', system-ui, sans-serif", googleSpec: 'Plus+Jakarta+Sans:wght@400;500;600;700', category: 'Modern', sample: 'Walk in Light' },
  { id: 'inter', label: 'Inter', familyCss: "'Inter', system-ui, sans-serif", googleSpec: 'Inter:wght@400;500;600;700', category: 'Modern', sample: 'Crystal Clear UI' },
  { id: 'poppins', label: 'Poppins', familyCss: "'Poppins', system-ui, sans-serif", googleSpec: 'Poppins:wght@400;500;600;700', category: 'Modern', sample: 'Warm Geometric' },
  { id: 'nunito', label: 'Nunito', familyCss: "'Nunito', system-ui, sans-serif", googleSpec: 'Nunito:wght@400;600;700', category: 'Modern', sample: 'Soft & Friendly' },
  { id: 'quicksand', label: 'Quicksand', familyCss: "'Quicksand', system-ui, sans-serif", googleSpec: 'Quicksand:wght@400;500;600;700', category: 'Modern', sample: 'Airy Rounded Flow' },

  // Classic Serif (4)
  { id: 'lora', label: 'Lora', familyCss: "'Lora', Georgia, serif", googleSpec: 'Lora:ital,wght@0,400;0,600;1,400', category: 'Classic Serif', sample: 'Timeless Scripture' },
  { id: 'playfair', label: 'Playfair Display', familyCss: "'Playfair Display', Georgia, serif", googleSpec: 'Playfair+Display:wght@400;600;700', category: 'Classic Serif', sample: 'Royal Editorial' },
  { id: 'merriweather', label: 'Merriweather', familyCss: "'Merriweather', Georgia, serif", googleSpec: 'Merriweather:wght@400;700', category: 'Classic Serif', sample: 'Reverent Reading' },
  { id: 'crimson-pro', label: 'Crimson Pro', familyCss: "'Crimson Pro', Georgia, serif", googleSpec: 'Crimson+Pro:wght@400;600;700', category: 'Classic Serif', sample: 'Sacred Psalms' },

  // Handwritten & Script (7)
  { id: 'caveat', label: 'Caveat (Handwritten)', familyCss: "'Caveat', cursive", googleSpec: 'Caveat:wght@500;600;700', category: 'Handwritten', sample: 'Personal Prayer Notes' },
  { id: 'patrick-hand', label: 'Patrick Hand', familyCss: "'Patrick Hand', cursive", googleSpec: 'Patrick+Hand', category: 'Handwritten', sample: 'Neat Daily Journal' },
  { id: 'kalam', label: 'Kalam (Handwritten)', familyCss: "'Kalam', cursive", googleSpec: 'Kalam:wght@400;700', category: 'Handwritten', sample: 'Expressive Penwork' },
  { id: 'dancing-script', label: 'Dancing Script', familyCss: "'Dancing Script', cursive", googleSpec: 'Dancing+Script:wght@500;700', category: 'Handwritten', sample: 'Mystical Elegance' },
  { id: 'shadows-light', label: 'Shadows Into Light', familyCss: "'Shadows Into Light', cursive", googleSpec: 'Shadows+Into+Light', category: 'Handwritten', sample: 'Gentle Whisper' },
  { id: 'pacifico', label: 'Pacifico (Script)', familyCss: "'Pacifico', cursive", googleSpec: 'Pacifico', category: 'Handwritten', sample: 'Joyful Brush' },
  { id: 'indie-flower', label: 'Indie Flower', familyCss: "'Indie Flower', cursive", googleSpec: 'Indie+Flower', category: 'Handwritten', sample: 'Hopeful & Free' },

  // Display & Mono (3)
  { id: 'cinzel', label: 'Cinzel (Sacred)', familyCss: "'Cinzel', Georgia, serif", googleSpec: 'Cinzel:wght@500;600;700', category: 'Display', sample: 'RIGHTEOUS LIVING' },
  { id: 'montserrat', label: 'Montserrat', familyCss: "'Montserrat', system-ui, sans-serif", googleSpec: 'Montserrat:wght@400;500;600;700', category: 'Display', sample: 'Bold & Modern' },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', familyCss: "'JetBrains Mono', ui-monospace, monospace", googleSpec: 'JetBrains+Mono:wght@400;600', category: 'Mono', sample: 'Clean Precision' },
];

export const DEFAULT_UI_FONT_ID = 'dm-sans';

const LOADED_FONTS = new Set<string>(['dm-sans', 'plus-jakarta', 'lora']);

export function getAppFont(id?: string): AppFontOption {
  return APP_FONTS.find((f) => f.id === id) || APP_FONTS[0];
}

export function ensureFontLoaded(font: AppFontOption): void {
  if (typeof document === 'undefined') return;
  if (LOADED_FONTS.has(font.id)) return;
  LOADED_FONTS.add(font.id);
  const linkId = `rl-font-${font.id}`;
  if (document.getElementById(linkId)) return;
  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${font.googleSpec}&display=swap`;
  document.head.appendChild(link);
}

export function loadAllPreviewFonts(): void {
  if (typeof document === 'undefined') return;
  const linkId = 'rl-all-20-fonts';
  if (document.getElementById(linkId)) return;
  const families = APP_FONTS.filter((f) => !LOADED_FONTS.has(f.id))
    .map((f) => `family=${f.googleSpec}`)
    .join('&');
  if (!families) return;
  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
  document.head.appendChild(link);
  APP_FONTS.forEach((f) => LOADED_FONTS.add(f.id));
}

export function applyUiFont(fontId?: string): void {
  if (typeof document === 'undefined') return;
  const font = getAppFont(fontId);
  ensureFontLoaded(font);
  document.documentElement.style.setProperty('--app-ui-font', font.familyCss);
  document.documentElement.setAttribute('data-ui-font', font.id);
}
