// Vérifie la connexion à Uptime Kuma et la lecture de la Status Page.
// Usage : node --env-file=.env scripts/test-kuma-status.js
import { connectUptimeKuma, disconnectUptimeKuma, getUptimeKumaStatusPage } from "../lib/uptime-kuma.js";

let connection;

try {
    connection = await connectUptimeKuma();

    const page = await getUptimeKumaStatusPage(connection);

    console.log("Configuration récupérée :", page.config.title);
    console.log("Logo :", page.config.icon);
    console.log("Groupes :", page.publicGroupList.length);

    for (const group of page.publicGroupList) {
        console.log(
            `- ${group.name} : ${group.monitorList.length} monitors`
        );
    }

    console.log("TEST RÉUSSI");
} catch (error) {
    console.error("TEST ÉCHOUÉ :", error.message);
} finally {
    disconnectUptimeKuma(connection?.socket);
}
