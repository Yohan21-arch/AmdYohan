import { parse } from "acorn";
import { read } from "./local.mjs";
// The baseline is a JS literal with one encoded share link. Interpret only
// that data grammar, never execute imported code or pass it to a VM.
function literal(node) {
  switch (node.type) {
    case "Literal":
      return node.value;
    case "ArrayExpression":
      return node.elements.map(literal);
    case "ObjectExpression":
      return Object.fromEntries(
        node.properties.map((p) => {
          if (
            p.type !== "Property" ||
            p.computed ||
            p.method ||
            p.kind !== "init"
          )
            throw Error("Unexpected property");
          const key = p.key.name ?? p.key.value;
          if (["__proto__", "constructor", "prototype"].includes(key))
            throw Error("Reserved property");
          return [key, literal(p.value)];
        }),
      );
    case "TemplateLiteral":
      return node.quasis
        .map(
          (q, i) =>
            q.value.cooked +
            (i < node.expressions.length ? literal(node.expressions[i]) : ""),
        )
        .join("");
    case "CallExpression":
      if (
        node.callee.type === "Identifier" &&
        node.callee.name === "encodeURIComponent" &&
        node.arguments.length === 1
      )
        return encodeURIComponent(literal(node.arguments[0]));
  }
  throw Error("Unsupported content expression: " + node.type);
}
export function parseContent(source = read("content.js")) {
  const decl = parse(source, { ecmaVersion: "latest" }).body[0];
  if (
    decl.type !== "VariableDeclaration" ||
    decl.declarations[0].id.name !== "portfolioContent"
  )
    throw Error("Missing content");
  return literal(decl.declarations[0].init);
}
