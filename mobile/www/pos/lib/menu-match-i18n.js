// Catalog for the standalone POS menu-reconciliation flow, not the entire POS.
export const menuMatchMessages = {
  en: {
    sales: 'Sales',
    pending: 'Waiting to sync',
    synced: 'Synced',
    refused: 'Needs attention',
    dismissed: 'Set aside',
    refusedOne: '{count} sale was refused by the server and still needs a decision. Open it to retry or set aside.',
    refusedOther: '{count} sales were refused by the server and still need a decision. Open each to retry or set aside.',
    asideNote: 'Set aside on {date}. The server does not have this sale. It is kept here as a record.',
    title: 'Choose the matching server dish',
    explanation: 'These lines could not be matched by name. Pick the dish each one refers to, then send again.',
    dish: 'Dish',
    choose: 'Choose a dish…',
    use: 'Use these dishes, then try again',
    everyLine: 'Choose a dish for every line listed above.',
    selectDish: 'Choose a dish from the server menu.',
    unavailable: 'That dish cannot be sold from this phone.',
    halfUnavailable: 'That dish has no half portion on the server menu.',
    missingAddOns: 'The server menu has no add-on for {names}. Ask the owner to add it, then try again.',
    refusalTitle: 'Dishes on this bill do not match the server menu',
    refusalHelp: 'Pick the matching dish below (or ask the owner to add it on the full app), then try again.',
    refusalReason: 'The server menu has no matching dish or add-on for {names}.',
    refusalFallback: 'Some dishes or add-ons on this bill could not be matched to the server menu.',
    missing: 'Not on the server menu: {names}',
    attention: 'Dishes to match: {names}.',
    saved: 'The sale is still on this phone; nothing was sent to the server.',
    retry: 'Try sending again',
    aside: 'Set aside (keep a copy here)',
    confirmAside: 'Set this sale aside? It stays on this phone as a record but will not be sent to the server unless you try again.',
    readyOne: 'Connected. {count} sale ready to send.',
    readyOther: 'Connected. {count} sales ready to send.',
    unmatchedOne: '{count} sale has dishes to match. Open Sales to review it.',
    unmatchedOther: '{count} sales have dishes to match. Open Sales to review them.',
  },
  es: {
    sales: 'Ventas',
    pending: 'Pendiente de sincronizar',
    synced: 'Sincronizada',
    refused: 'Requiere atención',
    dismissed: 'Apartada',
    refusedOne: 'El servidor rechazó {count} venta y todavía hay que decidir qué hacer. Ábrela para volver a enviarla o apartarla.',
    refusedOther: 'El servidor rechazó {count} ventas y todavía hay que decidir qué hacer. Abre cada una para volver a enviarla o apartarla.',
    asideNote: 'Apartada el {date}. El servidor no tiene esta venta. Se conserva aquí como registro.',
    title: 'Elige el plato correspondiente del servidor',
    explanation: 'No se encontraron coincidencias por nombre para estas líneas. Elige el plato que corresponde a cada una y vuelve a enviar la venta.',
    dish: 'Plato',
    choose: 'Elige un plato…',
    use: 'Usar estos platos y volver a intentar',
    everyLine: 'Elige un plato para cada una de las líneas anteriores.',
    selectDish: 'Elige un plato del menú del servidor.',
    unavailable: 'Ese plato no se puede vender desde este teléfono.',
    halfUnavailable: 'Ese plato no tiene media ración en el menú del servidor.',
    missingAddOns: 'El menú del servidor no tiene estos extras: {names}. Pide al propietario que los añada y vuelve a intentarlo.',
    refusalTitle: 'Los platos de esta cuenta no coinciden con el menú del servidor',
    refusalHelp: 'Elige el plato correspondiente abajo (o pide al propietario que lo añada desde la aplicación completa) y vuelve a intentarlo.',
    refusalReason: 'El menú del servidor no tiene un plato o extra que corresponda a {names}.',
    refusalFallback: 'Algunos platos o extras de esta cuenta no se pudieron vincular con el menú del servidor.',
    missing: 'No están en el menú del servidor: {names}',
    attention: 'Platos por vincular: {names}.',
    saved: 'La venta sigue en este teléfono; no se ha enviado nada al servidor.',
    retry: 'Volver a enviar',
    aside: 'Apartar (conservar una copia aquí)',
    confirmAside: '¿Quieres apartar esta venta? Se conservará en este teléfono, pero no se enviará al servidor hasta que vuelvas a intentarlo.',
    readyOne: 'Conectado. {count} venta lista para enviar.',
    readyOther: 'Conectado. {count} ventas listas para enviar.',
    unmatchedOne: '{count} venta tiene platos por vincular. Abre Ventas para revisarla.',
    unmatchedOther: '{count} ventas tienen platos por vincular. Abre Ventas para revisarlas.',
  },
  fr: {
    sales: 'Ventes',
    pending: 'En attente de synchronisation',
    synced: 'Synchronisée',
    refused: 'À vérifier',
    dismissed: 'Mise de côté',
    refusedOne: 'Le serveur a refusé {count} vente et une décision reste nécessaire. Ouvrez-la pour la renvoyer ou la mettre de côté.',
    refusedOther: 'Le serveur a refusé {count} ventes et une décision reste nécessaire. Ouvrez chacune pour la renvoyer ou la mettre de côté.',
    asideNote: 'Mise de côté le {date}. Le serveur ne possède pas cette vente. Elle est conservée ici comme historique.',
    title: 'Choisissez le plat correspondant sur le serveur',
    explanation: 'Aucune correspondance par nom n’a été trouvée pour ces lignes. Choisissez le plat correspondant à chacune, puis renvoyez la vente.',
    dish: 'Plat',
    choose: 'Choisissez un plat…',
    use: 'Utiliser ces plats et réessayer',
    everyLine: 'Choisissez un plat pour chacune des lignes ci-dessus.',
    selectDish: 'Choisissez un plat dans le menu du serveur.',
    unavailable: 'Ce plat ne peut pas être vendu depuis ce téléphone.',
    halfUnavailable: 'Ce plat n’est pas proposé en demi-portion dans le menu du serveur.',
    missingAddOns: 'Le menu du serveur ne contient pas ces suppléments : {names}. Demandez au propriétaire de les ajouter, puis réessayez.',
    refusalTitle: 'Les plats de cette addition ne correspondent pas au menu du serveur',
    refusalHelp: 'Choisissez le plat correspondant ci-dessous (ou demandez au propriétaire de l’ajouter dans l’application complète), puis réessayez.',
    refusalReason: 'Le menu du serveur ne contient aucun plat ou supplément correspondant à {names}.',
    refusalFallback: 'Certains plats ou suppléments de cette addition n’ont pas pu être associés au menu du serveur.',
    missing: 'Absents du menu du serveur : {names}',
    attention: 'Plats à associer : {names}.',
    saved: 'La vente est toujours sur ce téléphone ; rien n’a été envoyé au serveur.',
    retry: 'Renvoyer la vente',
    aside: 'Mettre de côté (garder une copie ici)',
    confirmAside: 'Mettre cette vente de côté ? Elle restera enregistrée sur ce téléphone, mais ne sera pas envoyée au serveur tant que vous ne réessayerez pas.',
    readyOne: 'Connecté. {count} vente prête à être envoyée.',
    readyOther: 'Connecté. {count} ventes prêtes à être envoyées.',
    unmatchedOne: '{count} vente contient des plats à associer. Ouvrez Ventes pour la vérifier.',
    unmatchedOther: '{count} ventes contiennent des plats à associer. Ouvrez Ventes pour les vérifier.',
  },
  it: {
    sales: 'Vendite',
    pending: 'In attesa di sincronizzazione',
    synced: 'Sincronizzata',
    refused: 'Da controllare',
    dismissed: 'Messa da parte',
    refusedOne: 'Il server ha rifiutato {count} vendita e occorre ancora decidere come procedere. Aprila per inviarla di nuovo o metterla da parte.',
    refusedOther: 'Il server ha rifiutato {count} vendite e occorre ancora decidere come procedere. Apri ciascuna per inviarla di nuovo o metterla da parte.',
    asideNote: 'Messa da parte il {date}. Il server non ha questa vendita. Viene conservata qui come registrazione.',
    title: 'Scegli il piatto corrispondente sul server',
    explanation: 'Non è stata trovata una corrispondenza per nome per queste righe. Scegli il piatto corrispondente a ciascuna e invia di nuovo la vendita.',
    dish: 'Piatto',
    choose: 'Scegli un piatto…',
    use: 'Usa questi piatti e riprova',
    everyLine: 'Scegli un piatto per ogni riga qui sopra.',
    selectDish: 'Scegli un piatto dal menu del server.',
    unavailable: 'Questo piatto non può essere venduto da questo telefono.',
    halfUnavailable: 'Questo piatto non è disponibile in mezza porzione nel menu del server.',
    missingAddOns: 'Nel menu del server mancano questi extra: {names}. Chiedi al titolare di aggiungerli, poi riprova.',
    refusalTitle: 'I piatti di questo conto non corrispondono al menu del server',
    refusalHelp: 'Scegli il piatto corrispondente qui sotto (oppure chiedi al titolare di aggiungerlo dall’applicazione completa), poi riprova.',
    refusalReason: 'Nel menu del server non c’è un piatto o un extra corrispondente a {names}.',
    refusalFallback: 'Non è stato possibile associare alcuni piatti o extra di questo conto al menu del server.',
    missing: 'Non presenti nel menu del server: {names}',
    attention: 'Piatti da associare: {names}.',
    saved: 'La vendita è ancora su questo telefono; non è stato inviato nulla al server.',
    retry: 'Invia di nuovo',
    aside: 'Metti da parte (conserva una copia qui)',
    confirmAside: 'Vuoi mettere da parte questa vendita? Resterà registrata su questo telefono, ma non verrà inviata al server finché non riproverai.',
    readyOne: 'Connesso. {count} vendita pronta per l’invio.',
    readyOther: 'Connesso. {count} vendite pronte per l’invio.',
    unmatchedOne: '{count} vendita contiene piatti da associare. Apri Vendite per controllarla.',
    unmatchedOther: '{count} vendite contengono piatti da associare. Apri Vendite per controllarle.',
  },
  pt: {
    sales: 'Vendas',
    pending: 'Aguardando sincronização',
    synced: 'Sincronizada',
    refused: 'Requer atenção',
    dismissed: 'Deixada de lado',
    refusedOne: 'O servidor recusou {count} venda e ainda é preciso decidir o que fazer. Abra a venda para tentar novamente ou deixá-la de lado.',
    refusedOther: 'O servidor recusou {count} vendas e ainda é preciso decidir o que fazer. Abra cada venda para tentar novamente ou deixá-la de lado.',
    asideNote: 'Deixada de lado em {date}. O servidor não tem esta venda. Ela continua registrada aqui.',
    title: 'Escolha o prato correspondente no servidor',
    explanation: 'Não foi possível associar estas linhas pelo nome. Escolha o prato correspondente a cada uma e envie a venda novamente.',
    dish: 'Prato',
    choose: 'Escolha um prato…',
    use: 'Usar estes pratos e tentar novamente',
    everyLine: 'Escolha um prato para cada linha acima.',
    selectDish: 'Escolha um prato do cardápio do servidor.',
    unavailable: 'Esse prato não pode ser vendido por este telefone.',
    halfUnavailable: 'Esse prato não tem meia porção no cardápio do servidor.',
    missingAddOns: 'O cardápio do servidor não tem estes adicionais: {names}. Peça ao proprietário para adicioná-los e tente novamente.',
    refusalTitle: 'Os pratos desta conta não correspondem ao cardápio do servidor',
    refusalHelp: 'Escolha o prato correspondente abaixo (ou peça ao proprietário para adicioná-lo no aplicativo completo) e tente novamente.',
    refusalReason: 'O cardápio do servidor não tem um prato ou adicional correspondente a {names}.',
    refusalFallback: 'Não foi possível associar alguns pratos ou adicionais desta conta ao cardápio do servidor.',
    missing: 'Não estão no cardápio do servidor: {names}',
    attention: 'Pratos para associar: {names}.',
    saved: 'A venda continua neste telefone; nada foi enviado ao servidor.',
    retry: 'Tentar enviar novamente',
    aside: 'Deixar de lado (manter uma cópia aqui)',
    confirmAside: 'Deixar esta venda de lado? Ela continuará registrada neste telefone, mas só será enviada ao servidor se você tentar novamente.',
    readyOne: 'Conectado. {count} venda pronta para enviar.',
    readyOther: 'Conectado. {count} vendas prontas para enviar.',
    unmatchedOne: '{count} venda tem pratos para associar. Abra Vendas para conferir.',
    unmatchedOther: '{count} vendas têm pratos para associar. Abra Vendas para conferir.',
  },
};

export function menuMatchLocale(savedLanguage, deviceLanguage) {
  const supported = value => {
    const language = String(value ?? '').toLowerCase().split(/[-_]/)[0];
    return Object.hasOwn(menuMatchMessages, language) ? language : null;
  };
  return supported(savedLanguage) || supported(deviceLanguage) || 'en';
}

export function menuMatchText(locale, key, values = {}) {
  const language = menuMatchLocale(locale);
  const message = menuMatchMessages[language][key] ?? menuMatchMessages.en[key];
  if (!message) throw new Error(`Unknown menu reconciliation message: ${key}`);
  // One pass: names containing braces or dollar replacement syntax stay literal.
  return message.replace(/\{(\w+)\}/g, (placeholder, name) => Object.hasOwn(values, name) ? String(values[name]) : placeholder);
}

export function menuMatchFailure(errorCode, errorValues = {}) {
  return { ok: false, errorCode, errorValues, error: menuMatchText('en', errorCode, errorValues) };
}

export function menuMismatchReason(sale, locale) {
  // Never reuse persisted English prose as the UI label, or rewrite the sale.
  return sale.unmatchedDishes?.length
    ? menuMatchText(locale, 'refusalReason', { names: sale.unmatchedDishes.join(', ') })
    : menuMatchText(locale, 'refusalFallback');
}

export function menuMatchSummary(result, locale) {
  const parts = [menuMatchText(locale, result.matched === 1 ? 'readyOne' : 'readyOther', { count: result.matched })];
  if (result.unmatched) parts.push(menuMatchText(locale, result.unmatched === 1 ? 'unmatchedOne' : 'unmatchedOther', { count: result.unmatched }));
  if (result.dishes?.length) parts.push(menuMatchText(locale, 'attention', { names: result.dishes.slice(0, 6).join(', ') + (result.dishes.length > 6 ? '…' : '') }));
  return parts.join(' ');
}
