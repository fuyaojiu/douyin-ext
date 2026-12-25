const MAX_CHARS = 60;

// 清洗成各系统和 File System Access API 都接受的文件夹名
export function safeName(raw: string): string {
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '');
  // 按码点截断，避免切坏 emoji；60 个汉字约 180 字节，低于文件系统 255 字节的上限
  const name = [...cleaned].slice(0, MAX_CHARS).join('').replace(/[.\s]+$/, '');
  if (name === '') return '未命名';
  // Windows 保留名，以及 Chrome 因安全原因拒绝创建的后缀
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) || /\.(lnk|local|scf|url)$/i.test(name)) return `${name}_`;
  return name;
}
