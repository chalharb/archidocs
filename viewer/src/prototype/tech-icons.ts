// PROTOTYPE (#231), throwaway: a technology's logo, from Simple Icons (CC0). Brands that asked to be left out of
// that set (Oracle, IBM, Microsoft, AWS, Java itself) have none; the card falls back to a two-letter monogram.
import {
  siAngular, siApachekafka, siDocker, siDotnet, siElasticsearch, siGo, siGraphql, siJavascript, siKeycloak, siKotlin, siKubernetes, siMongodb, siMysql,
  siNextdotjs, siNginx, siNodedotjs, siOpenjdk, siOpensearch, siPhp, siPostgresql, siPython, siRabbitmq, siReact, siRedis, siRuby, siRust, siSpring,
  siStripe, siSvelte, siSwift, siTypescript, siVuedotjs, type SimpleIcon,
} from "simple-icons";

/** Tried in order against one technology word, so "javascript" is caught before "java". */
const ICONS: [RegExp, SimpleIcon][] = [
  [/node(\.?js)?\b/i, siNodedotjs], [/angular/i, siAngular], [/typescript/i, siTypescript], [/javascript/i, siJavascript], [/\bjava\b|openjdk/i, siOpenjdk],
  [/kotlin/i, siKotlin], [/swift/i, siSwift], [/python/i, siPython], [/next\.?js/i, siNextdotjs], [/react/i, siReact], [/vue/i, siVuedotjs], [/svelte/i, siSvelte],
  [/spring/i, siSpring], [/\bgo(lang)?\b/i, siGo], [/rust/i, siRust], [/\.net|dotnet/i, siDotnet], [/php/i, siPhp], [/ruby/i, siRuby],
  [/postgres/i, siPostgresql], [/mysql/i, siMysql], [/mongo/i, siMongodb], [/redis/i, siRedis], [/kafka/i, siApachekafka], [/rabbitmq/i, siRabbitmq],
  [/opensearch/i, siOpensearch], [/elasticsearch/i, siElasticsearch], [/keycloak/i, siKeycloak], [/stripe/i, siStripe], [/graphql/i, siGraphql],
  [/nginx/i, siNginx], [/docker/i, siDocker], [/kubernetes|\bk8s\b/i, siKubernetes],
];

const find = (word: string) => ICONS.find(([test]) => test.test(word))?.[1];

/**
 * The logo for an Element: its `icon` Metadata if that names one, else the first word of its technology that has
 * one, in the order the author wrote them ("Kotlin, Swift" is Kotlin).
 */
export function techIcon(technology: string | undefined, override: string | undefined): SimpleIcon | undefined {
  if (override) return find(override);
  for (const word of (technology ?? "").split(/[,/()]+/)) {
    const icon = find(word);
    if (icon) return icon;
  }
  return undefined;
}
