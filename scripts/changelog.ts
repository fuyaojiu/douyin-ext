/** 取出 CHANGELOG 里 `## <version>` 那一节的正文；没有这一节或内容为空时报错。 */
export function releaseNotes(changelog: string, version: string): string {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `## ${version}`);
  if (start === -1) throw new Error(`CHANGELOG.md 里没有 "## ${version}" 这一节`);

  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const body = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  if (!body) throw new Error(`CHANGELOG.md 里 "## ${version}" 这一节没有内容`);
  return body;
}
