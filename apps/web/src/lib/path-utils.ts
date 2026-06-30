import path from "path";

export function isOutsideOrderTree(orderPath: string, filePath: string): boolean {
  const rel = path.relative(path.resolve(orderPath), path.resolve(filePath));
  return rel.startsWith("..") || path.isAbsolute(rel);
}
