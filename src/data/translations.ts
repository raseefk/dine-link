import { LanguageCode } from '../types';

export interface TranslationBundle {
  code: LanguageCode;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
  liveMenu: string;
  allCravings: string;
  mostOrdered: string;
  pureVeg: string;
  vegan: string;
  sweetFix: string;
  underPrice: string;
  offersCombos: string;
  allPoolside: string;
  chilledDrinks: string;
  lightBites: string;
  chefsSignature: string;
  poolsideFavorite: string;
  orderedToday: string;
  addToOrder: string;
  deliverTo: string;
  pairCombo: string;
  freshFromBar: string;
  chilledRefreshers: string;
  soldOut86: string;
  lovingExperience: string;
  tapGoogleReview: string;
  leaveGoogleReview: string;
  orderLabel: string;
  requestBill: string;
  browseOnlyNotice: string;
  customizeAdd: string;
  roomChargeReady: string;
}

export const TRANSLATIONS: Record<LanguageCode, TranslationBundle> = {
  EN: {
    code: 'EN',
    nativeLabel: 'English',
    dir: 'ltr',
    liveMenu: 'Live Menu',
    allCravings: 'All Cravings',
    mostOrdered: 'Most Ordered',
    pureVeg: 'Pure Veg',
    vegan: 'Vegan',
    sweetFix: 'Sweet Fix',
    underPrice: 'Under ₹200',
    offersCombos: 'Offers',
    allPoolside: 'All Poolside',
    chilledDrinks: 'Chilled Drinks',
    lightBites: 'Light Bites',
    chefsSignature: "Chef's Signature • Golden Pick",
    poolsideFavorite: 'Poolside Favorite',
    orderedToday: 'ordered today',
    addToOrder: 'Add to Table Order',
    deliverTo: 'Deliver to',
    pairCombo: '+ Combo',
    freshFromBar: 'Fresh From the Bar & Oven',
    chilledRefreshers: 'Chilled Drinks & Refreshers',
    soldOut86: "86'd",
    lovingExperience: 'Loving your table experience?',
    tapGoogleReview: 'Tap after settling your bill to share a quick 5-star Google review.',
    leaveGoogleReview: 'Leave a 1-Tap Google Review',
    orderLabel: 'Order',
    requestBill: 'Request Bill',
    browseOnlyNotice: 'Browse & Pager Mode — Tap Waiter or Request Bill anytime',
    customizeAdd: 'Customize',
    roomChargeReady: 'Room Charge Ready',
  },
  HI: {
    code: 'HI',
    nativeLabel: 'हिन्दी',
    dir: 'ltr',
    liveMenu: 'लाइव मेनू',
    allCravings: 'सभी व्यंजन',
    mostOrdered: 'सबसे लोकप्रिय',
    pureVeg: 'शुद्ध शाकाहारी',
    vegan: 'वीगन',
    sweetFix: 'मिठाई',
    underPrice: '₹200 से कम',
    offersCombos: 'ऑफ़र',
    allPoolside: 'पूलसाइड मेनू',
    chilledDrinks: 'ठंडे पेय',
    lightBites: 'हल्का नाश्ता',
    chefsSignature: 'शेफ की पसंद • गोल्डन पिक',
    poolsideFavorite: 'पूलसाइड पसंदीदा',
    orderedToday: 'आज ऑर्डर हुए',
    addToOrder: 'टेबल ऑर्डर में जोड़ें',
    deliverTo: 'यहाँ डिलीवर करें',
    pairCombo: '+ कॉम्बो',
    freshFromBar: 'ओवन और बार से ताज़ा',
    chilledRefreshers: 'ठंडे पेय और रिफ्रेशर',
    soldOut86: 'समाप्त',
    lovingExperience: 'क्या आपको हमारा अनुभव पसंद आया?',
    tapGoogleReview: 'बिल के बाद 5-स्टार Google समीक्षा देने के लिए टैप करें।',
    leaveGoogleReview: '1-टैप Google समीक्षा दें',
    orderLabel: 'ऑर्डर',
    requestBill: 'बिल मंगाएं',
    browseOnlyNotice: 'ब्राउज़ और पेजर मोड — वेटर या बिल के लिए टैप करें',
    customizeAdd: 'कस्टमाइज़',
    roomChargeReady: 'रूम चार्ज उपलब्ध',
  },
  ML: {
    code: 'ML',
    nativeLabel: 'മലയാളം',
    dir: 'ltr',
    liveMenu: 'ലൈവ് മെനു',
    allCravings: 'എല്ലാ വിഭവങ്ങളും',
    mostOrdered: 'ഏറ്റവും പ്രിയപ്പെട്ടത്',
    pureVeg: 'വെജ്',
    vegan: 'വീഗൻ',
    sweetFix: 'മധുരം',
    underPrice: '₹200-ൽ താഴെ',
    offersCombos: 'ഓഫറുകൾ',
    allPoolside: 'പൂൾസൈഡ് മെനു',
    chilledDrinks: 'തണുത്ത പാനീയങ്ങൾ',
    lightBites: 'ലഘുഭക്ഷണം',
    chefsSignature: 'ഷെഫ് സ്പെഷ്യൽ • ഗോൾഡൻ പിക്ക്',
    poolsideFavorite: 'പൂൾസൈഡ് സ്പെഷ്യൽ',
    orderedToday: 'ഇന്ന് ഓർഡർ ചെയ്തത്',
    addToOrder: 'ഓർഡറിൽ ചേർക്കുക',
    deliverTo: 'ഡെലിവറി',
    pairCombo: '+ കോംബോ',
    freshFromBar: 'ഓവനിൽ നിന്നും ബാറിൽ നിന്നും',
    chilledRefreshers: 'തണുത്ത പാനീയങ്ങൾ',
    soldOut86: 'തീർന്നു',
    lovingExperience: 'ഭക്ഷണം ഇഷ്ടമായോ?',
    tapGoogleReview: 'ബിൽ അടച്ച ശേഷം 5-സ്റ്റാർ Google റിവ്യൂ നൽകൂ.',
    leaveGoogleReview: '1-ടാപ്പ് Google റിവ്യൂ നൽകുക',
    orderLabel: 'ഓർഡർ',
    requestBill: 'ബിൽ ചോദിക്കുക',
    browseOnlyNotice: 'ബ്രൗസ് & പേജർ മോഡ് — സ്റ്റാഫിനെ വിളിക്കാം',
    customizeAdd: 'മാറ്റം വരുത്തുക',
    roomChargeReady: 'റൂം ചാർജ് ലഭ്യമാണ്',
  },
  AR: {
    code: 'AR',
    nativeLabel: 'العربية',
    dir: 'rtl',
    liveMenu: 'القائمة المباشرة',
    allCravings: 'كل الأطباق',
    mostOrdered: 'الأكثر طلباً',
    pureVeg: 'نباتي',
    vegan: 'نباتي صرف',
    sweetFix: 'حلويات',
    underPrice: 'أقل من ₹200',
    offersCombos: 'العروض',
    allPoolside: 'قائمة المسبح',
    chilledDrinks: 'مشروبات باردة',
    lightBites: 'وجبات خفيفة',
    chefsSignature: 'اختيار الشيف المميز',
    poolsideFavorite: 'المفضل بجانب المسبح',
    orderedToday: 'تم طلبه اليوم',
    addToOrder: 'أضف إلى طلب الطاولة',
    deliverTo: 'توصيل إلى',
    pairCombo: '+ كومبو',
    freshFromBar: 'طازج من الفرن والبار',
    chilledRefreshers: 'مشروبات منعشة',
    soldOut86: 'نفد',
    lovingExperience: 'هل استمتعت بتجربتك؟',
    tapGoogleReview: 'اضغط بعد دفع الفاتورة لترك تقييم 5 نجوم على جوجل.',
    leaveGoogleReview: 'تقييم جوجل بضغطة واحدة',
    orderLabel: 'الطلب',
    requestBill: 'طلب الفاتورة',
    browseOnlyNotice: 'وضع التصفح والنداء — اطلب النادل أو الفاتورة في أي وقت',
    customizeAdd: 'تخصيص',
    roomChargeReady: 'جاهز للخصم من الغرفة',
  },
  FR: {
    code: 'FR',
    nativeLabel: 'Français',
    dir: 'ltr',
    liveMenu: 'Menu en direct',
    allCravings: 'Toutes les envies',
    mostOrdered: 'Les plus commandés',
    pureVeg: 'Végétarien',
    vegan: 'Végan',
    sweetFix: 'Douceurs',
    underPrice: 'Moins de ₹200',
    offersCombos: 'Offres',
    allPoolside: 'Bord de piscine',
    chilledDrinks: 'Boissons fraîches',
    lightBites: 'Petites faims',
    chefsSignature: 'Signature du Chef • Choix Or',
    poolsideFavorite: 'Favori Piscine',
    orderedToday: 'commandés aujourd’hui',
    addToOrder: 'Ajouter à la commande',
    deliverTo: 'Livrer à',
    pairCombo: '+ Duo',
    freshFromBar: 'Frais du four et du bar',
    chilledRefreshers: 'Boissons glacées',
    soldOut86: 'Épuisé',
    lovingExperience: 'Vous aimez votre moment ?',
    tapGoogleReview: 'Appuyez après votre addition pour laisser un avis 5 étoiles.',
    leaveGoogleReview: 'Laisser un avis Google',
    orderLabel: 'Commande',
    requestBill: 'Addition',
    browseOnlyNotice: 'Mode Consultation & Appel — Appelez un serveur à tout moment',
    customizeAdd: 'Personnaliser',
    roomChargeReady: 'Note de chambre prête',
  },
};

export const DISH_TRANSLATIONS: Record<
  LanguageCode,
  Record<string, { name: string; description: string }>
> = {
  EN: {},
  HI: {
    'dish-tartine': {
      name: 'चार्ड सोरडो और एवोकाडो टार्टिन',
      description: 'कुरकुरी वुड-फायर्ड सोरडो, व्हीप्ड एवोकाडो, चेरी टमाटर और चिली ऑयल।',
    },
    'dish-cheesecake': {
      name: 'कैरामलाइज़्ड बास्क चीज़केक',
      description: 'टोस्टेड क्रस्ट के साथ मखमली वनीला बीन सेंटर।',
    },
    'dish-iced-latte': {
      name: 'सिंगल-ओरिजिन आइस्ड ओट लाटे',
      description: 'ठंडे क्रीमी ओट मिल्क पर डबल एस्प्रेसो।',
    },
    'dish-croissant': {
      name: 'डार्क चॉकलेट क्रोइसैन',
      description: 'फ्रेंच बटर पेस्ट्री में 70% सिंगल-ओरिजिन डार्क चॉकलेट।',
    },
    'dish-poke': {
      name: 'ट्रॉपिकल सैल्मन और मैंगो पोके',
      description: 'साशिमी सैल्मन, पका आम, एवोकाडो और तिल सिट्रस ग्लेज़।',
    },
    'dish-spritz': {
      name: 'स्पार्कलिंग मैंगो सिट्रस स्प्रिट्ज़',
      description: 'ताज़ा अल्फांसो आम, नींबू का रस और पुदीना।',
    },
  },
  ML: {
    'dish-tartine': {
      name: 'ചാർഡ് സോർഡോ & അവക്കാഡോ ടാർട്ടീൻ',
      description: 'ക്രിസ്പ് സോർഡോ ബ്രെഡ്, അവക്കാഡോ, തക്കാളി & ചില്ലി ഓയിൽ.',
    },
    'dish-cheesecake': {
      name: 'കാരമലൈസ്ഡ് ബാസ്ക് ചീസ്കേക്ക്',
      description: 'വാനില ബീൻ സെന്ററും ടോസ്റ്റഡ് ക്രസ്റ്റും.',
    },
    'dish-iced-latte': {
      name: 'ഐസ്ഡ് ഓട്ട് ലാറ്റെ',
      description: 'തണുത്ത ഓട്ട് മിൽക്കിൽ ഡബിൾ എസ്പ്രസ്സോ.',
    },
    'dish-croissant': {
      name: 'ഡാർക്ക് ചോക്ലേറ്റ് ക്രോസന്റ്',
      description: '70% ഡാർക്ക് കൊക്കോയും ഫ്രഞ്ച് ബട്ടർ പേസ്ട്രിയും.',
    },
    'dish-poke': {
      name: 'ട്രോപ്പിക്കൽ സാൽമൺ & മാംഗോ പോക്ക്',
      description: 'സാൽമൺ, മാങ്ങ, അവക്കാഡോ, എഡമാമെ & സിട്രസ് ഗ്ലേസ്.',
    },
    'dish-spritz': {
      name: 'സ്പാർക്ലിംഗ് മാംഗോ സിട്രസ് സ്പ്രിറ്റ്സ്',
      description: 'അൽഫോൻസോ മാമ്പഴം, നാരങ്ങ & പുതിന.',
    },
  },
  AR: {
    'dish-tartine': {
      name: 'تارتين العجين المخمر والأفوكادو',
      description: 'خبز مخمر محمص على الحطب، أفوكادو مخفوق، طماطم وزيت الفلفل.',
    },
    'dish-cheesecake': {
      name: 'تشيزكيك باسك بالكراميل',
      description: 'قلب فانيليا مخملي مع قشرة محمصة.',
    },
    'dish-iced-latte': {
      name: 'لاتيه الشوفان المثلج',
      description: 'إسبريسو مزدوج فوق حليب الشوفان الكريمي المبرد.',
    },
    'dish-croissant': {
      name: 'كرواسون الشوكولاتة الداكنة',
      description: 'شوكولاتة داكنة 70% داخل عجينة الزبدة الفرنسية.',
    },
    'dish-poke': {
      name: 'بوكي السلمون والمانجو الاستوائي',
      description: 'سلمون طازج، مانجو ناضج، أفوكادو وصلصة السمسم والحمضيات.',
    },
    'dish-spritz': {
      name: 'سبريتز المانجو والحمضيات الفوار',
      description: 'مانجو ألفونسو طازج، بشر ليمون ونعناع مجروش.',
    },
  },
  FR: {
    'dish-tartine': {
      name: 'Tartine Levain Grillé & Avocat',
      description: 'Pain au levain au feu de bois, avocat fouetté, tomates anciennes & huile pimentée.',
    },
    'dish-cheesecake': {
      name: 'Cheesecake Basque Caramélisé',
      description: 'Cœur velouté à la vanille avec croûte dorée.',
    },
    'dish-iced-latte': {
      name: 'Latte Glacé au Lait d’Avoine',
      description: 'Double expresso sur lait d’avoine glacé et onctueux.',
    },
    'dish-croissant': {
      name: 'Croissant au Chocolat Noir',
      description: 'Cacao 70% origine unique dans une pâte feuilletée pur beurre.',
    },
    'dish-poke': {
      name: 'Poke Saumon & Mangue Tropicale',
      description: 'Saumon sashimi, mangue mûre, avocat, edamame & glaçage sésame-agrumes.',
    },
    'dish-spritz': {
      name: 'Spritz Pétillant Mangue & Agrumes',
      description: 'Mangue Alphonso fraîche, zeste de citron vert & menthe pilée.',
    },
  },
};

export function detectBrowserLanguage(): LanguageCode {
  if (typeof navigator === 'undefined') return 'EN';
  const lang = navigator.language.toLowerCase();
  if (lang.startsWith('hi')) return 'HI';
  if (lang.startsWith('ml')) return 'ML';
  if (lang.startsWith('ar')) return 'AR';
  if (lang.startsWith('fr')) return 'FR';
  return 'EN';
}
