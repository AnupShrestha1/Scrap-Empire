import type { Plugin } from 'vite';

export function portalFiles(files: Readonly<Record<string, string>>): Plugin;

export function folderFiles(dir: string): Record<string, string>;
