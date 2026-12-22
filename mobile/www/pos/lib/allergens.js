// A phone snapshot is evidence captured earlier, never a current review assurance.
export function offlineAllergens(item, selectedIds = []) {
  const selected = (item.options || []).flatMap(g => g.choices || []).filter(c => selectedIds.includes(c.id));
  const summaries = [item.allergenInformation, ...selected.map(c => c.allergenInformation)].filter(s => s?.enabled);
  if (!summaries.length) return null;
  const results = new Map();
  for (const summary of summaries) for (const r of summary.results || []) {
    const previous = results.get(r.code);
    const state = previous?.state === 'PRESENT' || r.state === 'PRESENT' ? 'PRESENT'
      : previous?.state === 'MAY_CONTAIN' || r.state === 'MAY_CONTAIN' ? 'MAY_CONTAIN' : 'UNKNOWN';
    results.set(r.code, { code: r.code, name: r.name, state });
  }
  return { enabled: true, complete: false, offline: true, results: [...results.values()], legacyWarnings: [...new Set(summaries.flatMap(s => s.legacyWarnings || []))], capturedAt: summaries.map(s => s.capturedAt).sort()[0] };
}

const messages = {
  en: ['Saved allergen information — confirm with staff.', 'Contains', 'May contain', 'Unknown', 'Recorded warnings'],
  pt: ['Informações de alérgenos salvas — confirme com a equipe.', 'Contém', 'Pode conter', 'Desconhecido', 'Alertas registrados'],
  es: ['Información de alérgenos guardada: confirma con el personal.', 'Contiene', 'Puede contener', 'Desconocido', 'Advertencias registradas'],
  fr: ['Informations sur les allergènes enregistrées : vérifiez auprès du personnel.', 'Contient', 'Peut contenir', 'Inconnu', 'Avertissements enregistrés'],
  it: ['Informazioni sugli allergeni salvate: verifica con il personale.', 'Contiene', 'Può contenere', 'Sconosciuto', 'Avvertenze registrate'],
};
export function allergenMessages(language = 'en') { return messages[language.slice(0, 2)] || messages.en; }
