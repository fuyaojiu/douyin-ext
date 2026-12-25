// 内存里的 FileSystemDirectoryHandle，只实现插件用到的部分；名字规则和 Chrome 一致：不接受空名、斜杠、结尾的点
import type { DirHandle } from '../../src/zhihu/export-dir';

type Entry = Map<string, Entry> | Blob;

const notFound = () => new DOMException('A requested file or directory could not be found', 'NotFoundError');

export function createMemoryDir(name = '导出目录') {
  const root: Map<string, Entry> = new Map();
  let failWrites: DOMException | null = null;

  function check(n: string) {
    if (n === '' || /[/\\]/.test(n) || /[.\s]$/.test(n)) throw new TypeError(`Name is not allowed: ${n}`);
  }

  function handle(dir: Map<string, Entry>, dirName: string): DirHandle {
    return {
      name: dirName,
      async getDirectoryHandle(n, opts) {
        check(n);
        let entry = dir.get(n);
        if (entry === undefined) {
          if (!opts?.create) throw notFound();
          entry = new Map();
          dir.set(n, entry);
        }
        if (!(entry instanceof Map)) throw new DOMException('not a directory', 'TypeMismatchError');
        return handle(entry, n);
      },
      async getFileHandle(n, opts) {
        check(n);
        if (!dir.has(n) && !opts?.create) throw notFound();
        return {
          async getFile() {
            const entry = dir.get(n);
            if (!(entry instanceof Blob)) throw notFound();
            return entry;
          },
          async createWritable() {
            if (failWrites) throw failWrites;
            let data: string | Blob = '';
            return {
              async write(d) {
                data = d;
              },
              async close() {
                dir.set(n, new Blob([data]));
              },
            };
          },
        };
      },
    };
  }

  function walk(dir: Map<string, Entry>, prefix: string): string[] {
    return [...dir].flatMap(([n, e]) => (e instanceof Map ? walk(e, `${prefix}${n}/`) : [prefix + n]));
  }

  return {
    handle: handle(root, name),
    files: () => walk(root, '').sort(),
    async read(path: string): Promise<string> {
      let entry: Entry | undefined = root;
      for (const part of path.split('/')) entry = entry instanceof Map ? entry.get(part) : undefined;
      if (!(entry instanceof Blob)) throw new Error(`no file: ${path}`);
      return entry.text();
    },
    failWritesWith(e: DOMException | null) {
      failWrites = e;
    },
  };
}
