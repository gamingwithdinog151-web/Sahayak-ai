export const DICT = {
  en: {
    navDashboard: 'Dashboard',
    navScanner: 'AI Scanner',
    navProducts: 'Products',
    navReports: 'Inventory & Reports',
    navOrders: 'Orders',
    navSettings: 'Settings',
    greeting: 'Good morning',
    dashSubtitle: 'Here is the latest 3D shelf depth state, dim-light contrast audit, and supplier-split orders.',
    totalProducts: 'Total Products',
    runningLow: 'Running Low',
    outOfStock: 'Out of Stock',
    pendingOrders: 'Pending Orders',
    inventoryValue: 'Est. Inventory Value',
    shelfTitle: 'Latest Shelf — 3D Interactive Depth Twin',
    xrayToggle: 'X-Ray Depth View',
    claheToggle: 'Low-Light CLAHE Fix',
    freshnessToggle: 'Freshness / Expiry Check',
    scanShelfBtn: 'Scan Shelf',
    splitTitle: 'Auto-Split Draft Orders by Distributor',
    addCustomItem: 'Add Custom Item',
    listenToOrder: 'Listen to Order',
    stopListening: 'Stop Voice',
    liveWaPreview: 'Live WhatsApp Order Preview',
    copyMsg: 'Copy Message',
    openWa: 'Open WhatsApp',
    placeOrderLock: 'Place Order (Lock In-Transit)',
    godownBtn: 'Godown Stock',
    inTransitBadge: 'Order Placed / In Transit',
    offlineSimOn: 'Offline Mode (Caching Locally)',
    onlineLabel: 'Online',
  },
  hi: {
    navDashboard: 'डैशबोर्ड',
    navScanner: 'AI स्कैनर',
    navProducts: 'सामान सूची',
    navReports: 'रिपोर्ट और स्टॉक',
    navOrders: 'ऑर्डर',
    navSettings: 'सेटिंग्स',
    greeting: 'सुप्रभात',
    dashSubtitle: 'नवीनतम 3D शेल्फ स्थिति, कम रोशनी सुधार और सप्लायर के अनुसार ड्राफ्ट ऑर्डर।',
    totalProducts: 'कुल उत्पाद',
    runningLow: 'कम स्टॉक',
    outOfStock: 'स्टॉक खत्म',
    pendingOrders: 'लंबित ऑर्डर',
    inventoryValue: 'अनुमानित स्टॉक मूल्य',
    shelfTitle: 'नवीनतम शेल्फ — 3D इंटरैक्टिव ट्विन',
    xrayToggle: 'X-Ray गहराई व्यू',
    claheToggle: 'कम रोशनी CLAHE सुधार',
    freshnessToggle: 'एक्सपायरी / ताज़गी जांच',
    scanShelfBtn: 'शेल्फ स्कैन करें',
    splitTitle: 'सप्लायर अनुसार ड्राफ्ट ऑर्डर',
    addCustomItem: 'नया आइटम जोड़ें',
    listenToOrder: 'ऑर्डर सुनें',
    stopListening: 'आवाज़ रोकें',
    liveWaPreview: 'लाइव व्हाट्सएप ऑर्डर प्रीव्यू',
    copyMsg: 'मैसेज कॉपी करें',
    openWa: 'व्हाट्सएप खोलें',
    placeOrderLock: 'ऑर्डर पक्का करें (इन-ट्रांज़िट लॉक)',
    godownBtn: 'गोदाम स्टॉक',
    inTransitBadge: 'ऑर्डर हो चुका / रास्ते में',
    offlineSimOn: 'ऑफलाइन मोड (फोन में सेव)',
    onlineLabel: 'ऑनलाइन',
  },
};

export function tr(lang, key) {
  return DICT[lang]?.[key] ?? DICT.en[key] ?? key;
}

export function buildVoiceScript(lang, shopName, groups, grandTotal) {
  const activeGroups = groups.filter((g) => g.totalUnits > 0);
  if (!activeGroups.length) {
    return lang === 'hi'
      ? `${shopName} के लिए अभी कोई सक्रिय ड्राफ्ट ऑर्डर नहीं है।`
      : `There are currently no active draft order items for ${shopName}.`;
  }
  const parts = [];
  if (lang === 'hi') {
    parts.push(`${shopName} का ड्राफ्ट ऑर्डर।`);
    activeGroups.forEach((g) => {
      const itemsText = g.lines
        .filter((l) => l.qty > 0 && !l.state?.godown && !l.state?.inTransitLock)
        .map((l) => `${l.name} ${l.qty} ${l.unit || 'पैक'}, कुल ${Math.round(l.lineTotal)} रुपये`)
        .join(', ');
      parts.push(`${g.distributor.name} के लिए: ${itemsText}।`);
    });
    parts.push(`कुल ऑर्डर राशि ${Math.round(grandTotal)} रुपये है।`);
  } else {
    parts.push(`Draft order summary for ${shopName}.`);
    activeGroups.forEach((g) => {
      const itemsText = g.lines
        .filter((l) => l.qty > 0 && !l.state?.godown && !l.state?.inTransitLock)
        .map((l) => `${l.name}, ${l.qty} ${l.unit || 'packs'}, ${Math.round(l.lineTotal)} rupees`)
        .join('; ');
      parts.push(`For ${g.distributor.name}: ${itemsText}.`);
    });
    parts.push(`Combined grand total is ${Math.round(grandTotal)} rupees.`);
  }
  return parts.join(' ');
}

export function speakText(text, lang, onEnd) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new window.SpeechSynthesisUtterance(text);
    utter.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    utter.rate = 0.96;
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
