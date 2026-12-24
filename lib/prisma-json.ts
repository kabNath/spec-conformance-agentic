// JSON value accepted by a Prisma Json column.
//
// WHY NOT `Prisma.InputJsonValue`. That type only exists once `prisma generate` has produced the client. On
// a fresh checkout, in CI before the generate step, and in any environment that cannot reach
// binaries.prisma.sh, the namespace is empty and every reference to it is a type error — which is what the
// eight long-standing `tsc --noEmit` errors in this repository were: not defects in the logic, but a
// typecheck that silently required a generated client.
//
// This union is a strict SUBSET of Prisma's own `InputJsonValue` (which also admits Buffer and Decimal), so
// a value typed as `JsonInput` is assignable to the generated type once it exists. Narrowing is safe; it
// only means these call sites commit to plain JSON, which is what they were already passing.
type NestedJsonInput = JsonInput | null;

export type JsonInput =
  | string
  | number
  | boolean
  | NestedJsonInput[]
  | { [key: string]: NestedJsonInput };
