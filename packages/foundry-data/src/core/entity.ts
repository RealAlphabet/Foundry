import { randomUUID } from "node:crypto";
import type { JsonValue, SubjectReference } from "./types.js";

export type FieldKind =
  | "id"
  | "text"
  | "integer"
  | "boolean"
  | "datetime"
  | "json"
  | "enum"
  | "amount"
  | "subjectRef"
  | "encryptedText";

export type DefaultValue<T> = T | (() => T);

export interface FieldDefinition<TValue, THasDefault extends boolean = false> {
  readonly kind: FieldKind;
  readonly isNullable: boolean;
  readonly isIndexed: boolean;
  readonly isUnique: boolean;
  readonly isPrimary: boolean;
  readonly enumValues?: readonly string[];
  readonly defaultValue?: DefaultValue<TValue>;
  readonly __value?: TValue;
  readonly __hasDefault?: THasDefault;
}

export type AnyFieldDefinition = FieldDefinition<unknown, boolean>;
export type EntityFields = Record<string, AnyFieldDefinition>;

export class FieldBuilder<TValue, THasDefault extends boolean = false>
  implements FieldDefinition<TValue, THasDefault>
{
  readonly kind: FieldKind;
  readonly isNullable: boolean;
  readonly isIndexed: boolean;
  readonly isUnique: boolean;
  readonly isPrimary: boolean;
  readonly enumValues?: readonly string[];
  readonly defaultValue?: DefaultValue<TValue>;
  readonly __value?: TValue;
  readonly __hasDefault?: THasDefault;

  constructor(input: {
    kind: FieldKind;
    isNullable?: boolean;
    isIndexed?: boolean;
    isUnique?: boolean;
    isPrimary?: boolean;
    enumValues?: readonly string[];
    defaultValue?: DefaultValue<TValue>;
  }) {
    this.kind = input.kind;
    this.isNullable = input.isNullable ?? false;
    this.isIndexed = input.isIndexed ?? false;
    this.isUnique = input.isUnique ?? false;
    this.isPrimary = input.isPrimary ?? false;
    this.enumValues = input.enumValues;
    this.defaultValue = input.defaultValue;
  }

  nullableField(): FieldBuilder<TValue | null, THasDefault> {
    return this.clone({ isNullable: true }) as FieldBuilder<TValue | null, THasDefault>;
  }

  nullableValue(): FieldBuilder<TValue | null, THasDefault> {
    return this.nullableField();
  }

  nullableColumn(): FieldBuilder<TValue | null, THasDefault> {
    return this.nullableField();
  }

  nullable(): FieldBuilder<TValue | null, THasDefault> {
    return this.nullableField();
  }

  indexedColumn(): FieldBuilder<TValue, THasDefault> {
    return this.clone({ isIndexed: true });
  }

  indexed(): FieldBuilder<TValue, THasDefault> {
    return this.indexedColumn();
  }

  uniqueColumn(): FieldBuilder<TValue, THasDefault> {
    return this.clone({ isUnique: true, isIndexed: true });
  }

  unique(): FieldBuilder<TValue, THasDefault> {
    return this.uniqueColumn();
  }

  default(value: DefaultValue<TValue>): FieldBuilder<TValue, true> {
    return this.clone({ defaultValue: value }) as FieldBuilder<TValue, true>;
  }

  private clone<TNext = TValue, TNextDefault extends boolean = THasDefault>(
    patch: Partial<ConstructorParameters<typeof FieldBuilder<TValue>>[0]>
  ): FieldBuilder<TNext, TNextDefault> {
    return new FieldBuilder<TNext, TNextDefault>({
      kind: patch.kind ?? this.kind,
      isNullable: patch.isNullable ?? this.isNullable,
      isIndexed: patch.isIndexed ?? this.isIndexed,
      isUnique: patch.isUnique ?? this.isUnique,
      isPrimary: patch.isPrimary ?? this.isPrimary,
      enumValues: patch.enumValues ?? this.enumValues,
      defaultValue: (patch.defaultValue ?? this.defaultValue) as DefaultValue<TNext> | undefined
    });
  }
}

export interface EntityDefinition<TName extends string, TFields extends EntityFields> {
  readonly name: TName;
  readonly collection: string;
  readonly fields: TFields;
  readonly indexes: readonly (readonly string[])[];
}

export type FieldValue<TField> = TField extends FieldDefinition<infer TValue, boolean> ? TValue : never;
export type FieldHasDefault<TField> = TField extends FieldDefinition<unknown, infer THasDefault>
  ? THasDefault
  : false;

type RequiredInputKeys<TFields extends EntityFields> = {
  [K in keyof TFields]: FieldHasDefault<TFields[K]> extends true
    ? never
    : null extends FieldValue<TFields[K]>
      ? never
      : K;
}[keyof TFields];

type OptionalInputKeys<TFields extends EntityFields> = {
  [K in keyof TFields]: FieldHasDefault<TFields[K]> extends true
    ? K
    : null extends FieldValue<TFields[K]>
      ? K
      : never;
}[keyof TFields];

export type EntityRecord<TEntity extends EntityDefinition<string, EntityFields>> = {
  [K in keyof TEntity["fields"]]: FieldValue<TEntity["fields"][K]>;
};

export type EntityInput<TEntity extends EntityDefinition<string, EntityFields>> = {
  [K in RequiredInputKeys<TEntity["fields"]>]: FieldValue<TEntity["fields"][K]>;
} & {
  [K in OptionalInputKeys<TEntity["fields"]>]?: FieldValue<TEntity["fields"][K]>;
};

export function defineEntity<TName extends string, TFields extends EntityFields>(
  name: TName,
  definition: {
    collection: string;
    fields: TFields;
    indexes?: readonly (readonly string[])[];
  }
): EntityDefinition<TName, TFields> {
  return {
    name,
    collection: definition.collection,
    fields: definition.fields,
    indexes: definition.indexes ?? []
  };
}

export const field = {
  id(): FieldBuilder<string, true> {
    return new FieldBuilder<string, true>({
      kind: "id",
      isPrimary: true,
      isIndexed: true,
      isUnique: true,
      defaultValue: () => randomUUID()
    });
  },
  text(): FieldBuilder<string> {
    return new FieldBuilder<string>({ kind: "text" });
  },
  integer(): FieldBuilder<number> {
    return new FieldBuilder<number>({ kind: "integer" });
  },
  boolean(): FieldBuilder<boolean> {
    return new FieldBuilder<boolean>({ kind: "boolean" });
  },
  datetime(): FieldBuilder<string> {
    return new FieldBuilder<string>({ kind: "datetime" });
  },
  json<TValue extends JsonValue = JsonValue>(): FieldBuilder<TValue> {
    return new FieldBuilder<TValue>({ kind: "json" });
  },
  enumOf<const TValues extends readonly [string, ...string[]]>(
    values: TValues
  ): FieldBuilder<TValues[number]> {
    return new FieldBuilder<TValues[number]>({ kind: "enum", enumValues: values });
  },
  amount(): FieldBuilder<string> {
    return new FieldBuilder<string>({ kind: "amount" });
  },
  subjectRef(): FieldBuilder<SubjectReference> {
    return new FieldBuilder<SubjectReference>({ kind: "subjectRef" });
  },
  encryptedText(): FieldBuilder<string> {
    return new FieldBuilder<string>({ kind: "encryptedText" });
  }
};

export function resolveDefault<TValue>(fieldDefinition: FieldDefinition<TValue, boolean>): TValue | undefined {
  if (fieldDefinition.defaultValue === undefined) {
    return undefined;
  }
  return typeof fieldDefinition.defaultValue === "function"
    ? (fieldDefinition.defaultValue as () => TValue)()
    : fieldDefinition.defaultValue;
}
