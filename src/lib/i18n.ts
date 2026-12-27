export type UiLanguage = 'en' | 'nyn' | 'lg' | 'sw';

export interface LanguageOption {
  id: UiLanguage;
  label: string;
  nativeLabel: string;
  region: string;
}

export const UI_LANGUAGES: LanguageOption[] = [
  { id: 'en', label: 'English', nativeLabel: 'English', region: 'Global' },
  { id: 'nyn', label: 'Runyankore-Rukiga', nativeLabel: 'Orunyankore / Orukiga', region: 'Western Uganda' },
  { id: 'lg', label: 'Luganda', nativeLabel: 'Oluganda', region: 'Central Uganda' },
  { id: 'sw', label: 'Kiswahili', nativeLabel: 'Kiswahili', region: 'East Africa' },
];

export type UiKey =
  | 'nav.today'
  | 'nav.bible'
  | 'nav.library'
  | 'nav.prayer'
  | 'nav.saved'
  | 'nav.studio'
  | 'nav.chat'
  | 'nav.settings'
  | 'today.beginSession'
  | 'today.exploreLibrary'
  | 'today.dailyPrayer'
  | 'today.openGuidedPrayer'
  | 'today.dailyExamen'
  | 'today.openDailyExamen'
  | 'today.sessionsAvailable'
  | 'today.completed'
  | 'today.dayStreak'
  | 'today.savedOffline'
  | 'today.dailyChannels'
  | 'today.toolsHeading'
  | 'today.toolsSubtitle'
  | 'today.toolExplorer'
  | 'today.toolExplorerSub'
  | 'today.toolTranscriber'
  | 'today.toolTranscriberSub'
  | 'today.toolChatbot'
  | 'today.toolChatbotSub'
  | 'today.toolMatatu'
  | 'today.toolMatatuSub'
  | 'today.toolTts'
  | 'today.toolTtsSub'
  | 'today.toolFreeUpload'
  | 'today.toolFreeUploadSub'
  | 'today.toolBrowser'
  | 'today.toolBrowserSub'
  | 'today.goodMorning'
  | 'today.goodAfternoon'
  | 'today.goodEvening'
  | 'library.title'
  | 'library.subtitle'
  | 'library.allChannels'
  | 'saved.title'
  | 'saved.offline'
  | 'saved.bookmarks'
  | 'settings.title'
  | 'settings.subtitle'
  | 'settings.language'
  | 'settings.font'
  | 'settings.permissions'
  | 'common.back'
  | 'common.close'
  | 'common.open'
  | 'common.save'
  | 'common.cancel'
  | 'common.delete'
  | 'common.copy'
  | 'common.download'
  | 'common.search'
  | 'common.play'
  | 'common.pause';

const TRANSLATIONS: Record<UiLanguage, Record<UiKey, string>> = {
  en: {
    'nav.today': 'Today',
    'nav.bible': 'Bible',
    'nav.library': 'Library',
    'nav.prayer': 'Prayer',
    'nav.saved': 'Saved',
    'nav.studio': 'Studio',
    'nav.chat': 'Chat',
    'nav.settings': 'Settings',
    'today.beginSession': 'Begin Today’s Session',
    'today.exploreLibrary': 'Explore Library',
    'today.dailyPrayer': 'Daily Prayer',
    'today.openGuidedPrayer': 'Open guided prayer',
    'today.dailyExamen': 'Daily Examen',
    'today.openDailyExamen': 'Open daily examen',
    'today.sessionsAvailable': 'Sessions Available',
    'today.completed': 'Completed',
    'today.dayStreak': 'Day Streak',
    'today.savedOffline': 'Saved Offline',
    'today.dailyChannels': 'Daily Content Channels',
    'today.toolsHeading': 'Power Suite & Studio Tools',
    'today.toolsSubtitle': 'Universal file explorer, AI transcriber, Ask Anything chatbot, realistic TTS, Matatu cards & free unlimited hosting.',
    'today.toolExplorer': 'All-Files Explorer',
    'today.toolExplorerSub': 'Browse storage & open any file in-app',
    'today.toolTranscriber': 'Audio Transcriber',
    'today.toolTranscriberSub': 'Fast AI speech-to-text, SRT/PDF/DOCX',
    'today.toolChatbot': 'Ask Anything AI',
    'today.toolChatbotSub': 'Smart chat assistant for any question',
    'today.toolMatatu': 'Matatu Cards',
    'today.toolMatatuSub': 'Play classic Matatu vs System AI',
    'today.toolTts': 'AI Text-to-Speech',
    'today.toolTtsSub': 'Lifelike voice up to 900,000 chars',
    'today.toolFreeUpload': 'Unlimited Free Host',
    'today.toolFreeUploadSub': 'Upload freely without Firebase limits',
    'today.toolBrowser': 'Desktop Browser',
    'today.toolBrowserSub': 'Open any site in full desktop mode',
    'today.goodMorning': 'Good morning',
    'today.goodAfternoon': 'Good afternoon',
    'today.goodEvening': 'Good evening',
    'library.title': 'Content Library',
    'library.subtitle': 'Search, stream, read with synced audio, or download any resource.',
    'library.allChannels': 'All Channels',
    'saved.title': 'Saved & Offline',
    'saved.offline': 'Offline',
    'saved.bookmarks': 'Bookmarks',
    'settings.title': 'Settings',
    'settings.subtitle': 'Personalize language, 20 fonts, permissions, colors, motion, and offline APK packaging.',
    'settings.language': 'App Interface Language',
    'settings.font': 'App Font Style (20 Fonts)',
    'settings.permissions': 'App Permissions Center',
    'common.back': 'Back',
    'common.close': 'Close',
    'common.open': 'Open',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.delete': 'Delete',
    'common.copy': 'Copy',
    'common.download': 'Download',
    'common.search': 'Search',
    'common.play': 'Play',
    'common.pause': 'Pause',
  },
  nyn: {
    'nav.today': 'Erizooba',
    'nav.bible': 'Baibuli',
    'nav.library': 'Ebitabo',
    'nav.prayer': 'Okushaba',
    'nav.saved': 'Ebibiikirwe',
    'nav.studio': 'Situdiyo',
    'nav.chat': 'Ekiganiro',
    'nav.settings': 'Entebeekanisa',
    'today.beginSession': 'Tandika Okushaba kw’Erizooba',
    'today.exploreLibrary': 'Reeba Ebitabo',
    'today.dailyPrayer': 'Okushaba kw’Erizooba',
    'today.openGuidedPrayer': 'Igura okushaba okurikwebemberwa',
    'today.dailyExamen': 'Okweshwijuma kw’Erizooba',
    'today.openDailyExamen': 'Igura okweshwijuma kw’omwoyo',
    'today.sessionsAvailable': 'Ebirimu Ebyeboneire',
    'today.completed': 'Ebiwaaherize',
    'today.dayStreak': 'Ebiro Ebikuratanire',
    'today.savedOffline': 'Ebibiikirwe ahari foni',
    'today.dailyChannels': 'Emishomo y’Erizooba',
    'today.toolsHeading': 'Ebikwato by’Amaani',
    'today.toolsSubtitle': 'Ebiri omu foni, okuhindura amalaka omu buhandiiki, AI Chatbot, TTS, Matatu n’okubiika eby’obusa.',
    'today.toolExplorer': 'Fayiro Zoona',
    'today.toolExplorerSub': 'Igura fayiro yoona omu app egi',
    'today.toolTranscriber': 'Eiraka → Ebihandiiko',
    'today.toolTranscriberSub': 'Hindura amalaka mangu · SRT/PDF/DOCX',
    'today.toolChatbot': 'Buuza AI Ekibuuza',
    'today.toolChatbotSub': 'Garukamu ekibuuzo kyoona',
    'today.toolMatatu': 'Omuzano gwa Matatu',
    'today.toolMatatuSub': 'Zaana Matatu na Kompyuta',
    'today.toolTts': 'Ebihandiiko → Eiraka',
    'today.toolTtsSub': 'Eiraka ry’obuhangwa (900,000 chars)',
    'today.toolFreeUpload': 'Okubiika kw’Obusa',
    'today.toolFreeUploadSub': 'Oteeka ebyawe hatariho Firebase',
    'today.toolBrowser': 'Burauza ya Kompyuta',
    'today.toolBrowserSub': 'Igura emikutu yoona nka Desktop',
    'today.goodMorning': 'Oraire ota',
    'today.goodAfternoon': 'Osiibire ota',
    'today.goodEvening': 'Osiibire ota (orwebagyo)',
    'library.title': 'Ebiri omu Bitabo',
    'library.subtitle': 'Sherura, hurikiza, shoma hamwe n’eiraka, nari obiike.',
    'library.allChannels': 'Byona',
    'saved.title': 'Ebibiikirwe',
    'saved.offline': 'Aha foni',
    'saved.bookmarks': 'Ebitongoozibwe',
    'settings.title': 'Entebeekanisa',
    'settings.subtitle': 'Hindura orurimi, fonti 20, orusa, erangi n’okubiika.',
    'settings.language': 'Orurimi rwa App',
    'settings.font': 'Enkura y’Enuguta (Fonti 20)',
    'settings.permissions': 'Orusa rwa App',
    'common.back': 'Garuka',
    'common.close': 'Kinga',
    'common.open': 'Igura',
    'common.save': 'Biika',
    'common.cancel': 'Reka',
    'common.delete': 'Sazaamu',
    'common.copy': 'Kopa',
    'common.download': 'Wanura',
    'common.search': 'Sherura',
    'common.play': 'Teeka',
    'common.pause': 'Yemera',
  },
  lg: {
    'nav.today': 'Leero',
    'nav.bible': 'Bayibuli',
    'nav.library': 'Ebitabo',
    'nav.prayer': 'Essaala',
    'nav.saved': 'Ebitereke',
    'nav.studio': 'Situdiyo',
    'nav.chat': 'Okunyumya',
    'nav.settings': 'Enteekateeka',
    'today.beginSession': 'Tandika Essaala ya Leero',
    'today.exploreLibrary': 'Laba Ebitabo',
    'today.dailyPrayer': 'Essaala ya Leero',
    'today.openGuidedPrayer': 'Ggulawo essaala erambikibwa',
    'today.dailyExamen': 'Okwekebera kwa Leero',
    'today.openDailyExamen': 'Ggulawo okwekebera kw’omwoyo',
    'today.sessionsAvailable': 'Ebiriwo',
    'today.completed': 'Ebimaliriziddwa',
    'today.dayStreak': 'Ennaku Eziddiringana',
    'today.savedOffline': 'Ebitereke awatali yintaneeti',
    'today.dailyChannels': 'Emikolo gya Leero',
    'today.toolsHeading': 'Ebikozesebwa eby’Amaanyi',
    'today.toolsSubtitle': 'Fayiro z’essimu, okuwandiika amaloboozi, AI Chatbot, TTS, Matatu n’okutereka okw’obwereere.',
    'today.toolExplorer': 'Fayiro Zonna',
    'today.toolExplorerSub': 'Ggulawo fayiro yonna munda mu app',
    'today.toolTranscriber': 'Eddoboozi → Ebigambo',
    'today.toolTranscriberSub': 'Kyusa eddoboozi mangu · SRT/PDF/DOCX',
    'today.toolChatbot': 'Buuza AI',
    'today.toolChatbotSub': 'Kuddamu ekibuuzo kyonna',
    'today.toolMatatu': 'Omuzannyo gwa Matatu',
    'today.toolMatatuSub': 'Zannya Matatu ne Sisitimu',
    'today.toolTts': 'Ebigambo → Eddoboozi',
    'today.toolTtsSub': 'Eddoboozi ery’amazima (900,000 chars)',
    'today.toolFreeUpload': 'Okutereka okw’Obwereere',
    'today.toolFreeUploadSub': 'Teeka byonna awatali Firebase',
    'today.toolBrowser': 'Bulaawuza ya Kompyuta',
    'today.toolBrowserSub': 'Ggulawo emikutu mu Desktop mode',
    'today.goodMorning': 'Wasuze otya',
    'today.goodAfternoon': 'Osiibye otya',
    'today.goodEvening': 'Osiibye otya (akawungeezi)',
    'library.title': 'Etterekero ly’Ebirimu',
    'library.subtitle': 'Noonya, wuliriza, soma n’eddoboozi, oba wanula.',
    'library.allChannels': 'Byonna',
    'saved.title': 'Ebitereke',
    'saved.offline': 'Awatali Net',
    'saved.bookmarks': 'Ebitongoddwa',
    'settings.title': 'Enteekateeka',
    'settings.subtitle': 'Kyusa olulimi, funti 20, olukusa, langi n’okutereka.',
    'settings.language': 'Olulimi lwa App',
    'settings.font': 'Enkula y’Ennukuta (Funti 20)',
    'settings.permissions': 'Olukusa lwa App',
    'common.back': 'Ddayo',
    'common.close': 'Ggalawo',
    'common.open': 'Ggulawo',
    'common.save': 'Tereka',
    'common.cancel': 'Sazaamu',
    'common.delete': 'Gyawo',
    'common.copy': 'Koppa',
    'common.download': 'Wanula',
    'common.search': 'Noonya',
    'common.play': 'Zannya',
    'common.pause': 'Yimiriza',
  },
  sw: {
    'nav.today': 'Leo',
    'nav.bible': 'Biblia',
    'nav.library': 'Maktaba',
    'nav.prayer': 'Maombi',
    'nav.saved': 'Vilivyohifadhiwa',
    'nav.studio': 'Studio',
    'nav.chat': 'Gumzo',
    'nav.settings': 'Mipangilio',
    'today.beginSession': 'Anza Kipindi cha Leo',
    'today.exploreLibrary': 'Fungua Maktaba',
    'today.dailyPrayer': 'Maombi ya Leo',
    'today.openGuidedPrayer': 'Fungua maombi yanayoongozwa',
    'today.dailyExamen': 'Tafakari ya Leo',
    'today.openDailyExamen': 'Fungua tafakari ya kiroho',
    'today.sessionsAvailable': 'Vipindi Vilivyopo',
    'today.completed': 'Vilivyokamilika',
    'today.dayStreak': 'Siku Mfululizo',
    'today.savedOffline': 'Nje ya Mtandao',
    'today.dailyChannels': 'Idhaa za Leo',
    'today.toolsHeading': 'Zana Kuu za Leo',
    'today.toolsSubtitle': 'Kichunguzi cha faili, ubadilishaji sauti kuwa maandishi, AI Chatbot, TTS, Matatu na hifadhi ya bure.',
    'today.toolExplorer': 'Faili Zote',
    'today.toolExplorerSub': 'Fungua faili yoyote ndani ya app',
    'today.toolTranscriber': 'Sauti → Maandishi',
    'today.toolTranscriberSub': 'Haraka na AI · SRT/PDF/DOCX',
    'today.toolChatbot': 'Uliza AI Chochote',
    'today.toolChatbotSub': 'Majibu kwa swali lolote duniani',
    'today.toolMatatu': 'Mchezo wa Matatu',
    'today.toolMatatuSub': 'Cheza Matatu dhidi ya AI',
    'today.toolTts': 'Maandishi → Sauti',
    'today.toolTtsSub': 'Sauti halisi hadi herufi 900,000',
    'today.toolFreeUpload': 'Hifadhi ya Bure',
    'today.toolFreeUploadSub': 'Pakia bila kikomo cha Firebase',
    'today.toolBrowser': 'Kivinjari cha Kompyuta',
    'today.toolBrowserSub': 'Fungua tovuti kwa muundo wa Desktop',
    'today.goodMorning': 'Habari za asubuhi',
    'today.goodAfternoon': 'Habari za mchana',
    'today.goodEvening': 'Habari za jioni',
    'library.title': 'Maktaba ya Maudhui',
    'library.subtitle': 'Tafuta, sikiliza, soma na sauti, au pakua.',
    'library.allChannels': 'Zote',
    'saved.title': 'Vilivyohifadhiwa',
    'saved.offline': 'Nje ya Mtandao',
    'saved.bookmarks': 'Alamisho',
    'settings.title': 'Mipangilio',
    'settings.subtitle': 'Badilisha lugha, fonti 20, ruhusa, rangi na hifadhi.',
    'settings.language': 'Lugha ya App',
    'settings.font': 'Aina ya Fonti (Fonti 20)',
    'settings.permissions': 'Ruhusa za App',
    'common.back': 'Rudi',
    'common.close': 'Funga',
    'common.open': 'Fungua',
    'common.save': 'Hifadhi',
    'common.cancel': 'Ghairi',
    'common.delete': 'Futa',
    'common.copy': 'Nakili',
    'common.download': 'Pakua',
    'common.search': 'Tafuta',
    'common.play': 'Cheza',
    'common.pause': 'Sitisha',
  },
};

export function tr(lang: UiLanguage | undefined, key: UiKey): string {
  const active = lang && TRANSLATIONS[lang] ? lang : 'en';
  return TRANSLATIONS[active][key] || TRANSLATIONS.en[key] || key;
}
