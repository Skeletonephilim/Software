export async function titlePlace(artists, taken) {
  try {
    const tags = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(400) });
    if (!tags.ok) return '';
    const listed = await tags.json();
    const model = listed.models?.[0]?.name;
    if (!model) return '';
    const response = await fetch('http://127.0.0.1:11434/api/generate', {
      method: 'POST',
      signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        prompt: `Name one original place on a personal music map. It must be a room, block, bunker, yard, or club. The artists who belong there are: ${(artists || []).join(', ') || 'unknown'}. Do not use a real venue or an artist name. Two or three words, uppercase. Avoid: ${(taken || []).join(', ') || 'none'}. Reply with only the place name.`,
      }),
    });
    if (!response.ok) return '';
    const json = await response.json();
    const name = String(json.response || '').trim().split('\n')[0].replace(/[".*]/g, '').slice(0, 28).toUpperCase();
    const used = new Set((taken || []).map((item) => String(item).toUpperCase()));
    if (name.length < 4 || used.has(name)) return '';
    return name;
  } catch {
    return '';
  }
}
