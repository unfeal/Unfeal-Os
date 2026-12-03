const categories = new Set(["Anforderung", "Entscheidung", "Präferenz"]);

function parseKnowledgePoints(response) {
  if (typeof response !== "string") return [];
  const json = response.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  let points;
  try { points = JSON.parse(json); } catch { return []; }
  if (!Array.isArray(points) || points.length > 8) return [];
  return points.flatMap((point) => {
    if (!point || !categories.has(point.category) || typeof point.title !== "string" || typeof point.content !== "string") return [];
    const { category } = point;
    const title = point.title.trim();
    const content = point.content.trim();
    if (!title || title.length > 90 || !content || content.length > 360 || /[\r\n]/.test(title + content)) return [];
    return [{ category, title, content }];
  });
}

module.exports = { parseKnowledgePoints };
