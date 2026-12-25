// File System Access API 里用到的部分；测试用内存实现代替
export interface FileHandle {
  getFile(): Promise<Blob>;
  createWritable(): Promise<{ write(data: string | Blob): Promise<void>; close(): Promise<void> }>;
}
export interface DirHandle {
  readonly name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandle>;
}

export interface ExportDir {
  // 文件或上级文件夹不存在时返回 null
  readText(path: string[]): Promise<string | null>;
  write(path: string[], data: string | Blob): Promise<void>;
}

export const ROOT_NAME = '知乎导出';

export async function exportRoot<T extends DirHandle>(picked: T): Promise<T> {
  return picked.name === ROOT_NAME ? picked : ((await picked.getDirectoryHandle(ROOT_NAME, { create: true })) as T);
}

export function createExportDir(root: DirHandle): ExportDir {
  async function parentOf(path: string[], create: boolean): Promise<DirHandle> {
    let dir = root;
    for (const name of path.slice(0, -1)) dir = await dir.getDirectoryHandle(name, { create });
    return dir;
  }

  return {
    async readText(path) {
      try {
        const file = await (await parentOf(path, false)).getFileHandle(path.at(-1)!);
        return await (await file.getFile()).text();
      } catch (e) {
        if (e instanceof DOMException && e.name === 'NotFoundError') return null;
        throw e;
      }
    },
    // createWritable 先写临时文件，close 时才替换，中断不会留下半截文件
    async write(path, data) {
      const file = await (await parentOf(path, true)).getFileHandle(path.at(-1)!, { create: true });
      const writable = await file.createWritable();
      await writable.write(data);
      await writable.close();
    },
  };
}
