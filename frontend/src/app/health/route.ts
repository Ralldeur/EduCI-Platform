// Sonde de vie du conteneur (HEALTHCHECK du Dockerfile). Pas de session ni
// d'appel aux autres services : répond tant que le serveur Next tourne.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "UP" });
}
