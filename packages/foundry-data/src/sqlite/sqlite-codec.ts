export function sqliteType(kind: string): string {
  switch (kind) {
    case "integer":
    case "boolean":
      return "INTEGER";
    case "json":
    case "id":
    case "text":
    case "datetime":
    case "enum":
    case "amount":
    case "encryptedText":
      return "TEXT";
    default:
      return "TEXT";
  }
}

export function literalDefaultSql(value: unknown): string | undefined {
  if (value === undefined || typeof value === "function") {
    return undefined;
  }
  if (value === null) {
    return "NULL";
  }
  if (typeof value === "boolean") {
    return value ? "1" : "0";
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "string") {
    return `'${value.replaceAll("'", "''")}'`;
  }
  return `'${JSON.stringify(value).replaceAll("'", "''")}'`;
}

export function toSqlValue(value: unknown): unknown {
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "object" && value !== null) {
    return JSON.stringify(value);
  }
  return value;
}

export function fromSqlValue(kind: string, value: unknown): unknown {
  if (value === null) {
    return null;
  }
  if (kind === "boolean") {
    return value === 1;
  }
  if (kind === "json") {
    return JSON.parse(String(value));
  }
  return value;
}

