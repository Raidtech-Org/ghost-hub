// Découverte OIDC non bloquante : si Authentik n'est pas encore prêt
// (redémarrage du serveur, coupure), Honey démarre quand même et réessaie
// en arrière-plan. La connexion renvoie 503 en attendant.

import * as oidc from "openid-client"
import { settings } from "./settings.js"

let oidcConfig = null
let oidcDiscovery = null

export function getOidcConfig() {
    if (oidcConfig) return Promise.resolve(oidcConfig)

    if (!oidcDiscovery) {
        oidcDiscovery = oidc
            .discovery(new URL(settings.oidc.issuer), settings.oidc.clientId, settings.oidc.clientSecret)
            .then(config => {
                oidcConfig = config
                console.log("Authentik OIDC discovery successful")
                return config
            })
            .finally(() => {
                oidcDiscovery = null
            })
    }

    return oidcDiscovery
}

export function startOidcDiscovery() {
    ;(async () => {
        for (let attempt = 1; !oidcConfig; attempt++) {
            try {
                await getOidcConfig()
            } catch (error) {
                const delay = Math.min(60_000, 2_000 * 2 ** (attempt - 1))
                console.warn(
                    `Authentik OIDC discovery failed (attempt ${attempt}): ${error.message}. Retrying in ${delay / 1000}s`
                )
                await new Promise(resolve => setTimeout(resolve, delay))
            }
        }
    })()
}

// Renvoie la configuration OIDC, ou répond 503 et renvoie null.
export async function requireOidc(res) {
    try {
        return await getOidcConfig()
    } catch {
        res.status(503).send("Authentication service is starting. Please retry in a moment.")
        return null
    }
}
