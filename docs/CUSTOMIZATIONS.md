# Changements de Ghost Hub

Ghost Hub est un fork de [Raidtech Hub](https://github.com/raidoudou/raidtech-hub), basé sur [Honey](https://github.com/dani3l0/honey) par dani3l0.

## Retiré par rapport à Raidtech Hub

- Intégration Uptime Kuma (création et synchronisation des moniteurs, page de statut) et la dépendance `socket.io-client`.
- Page Roadmap (ShipShipShip), notifications de version et visionneuse d'images.
- Logo et textes Raidtech.

## Ajouté

- Personnalisation par l'administrateur depuis l'interface : titre, sous-titre, logo central, favicon, fonds d'écran clair et sombre (`routes/branding.js`).
- Hébergement de pages web et de sites statiques à `/p/<adresse>/`, isolés par la directive CSP `sandbox` (`routes/sites.js`, `lib/sites.js`).
- Les services acceptent une adresse locale au Hub (`/p/mon-site/`) en plus des URL http(s).
- Focus clavier visible sur les contrôles du Hub.

## Hérité de Raidtech Hub

- Backend Express (`server.js`, `routes/`, `lib/`), sessions SQLite.
- Connexion OIDC (Authentik…) avec groupe administrateur, ou compte administrateur local.
- Mode édition : ajouter, modifier, supprimer et réordonner les services.
- Particules en thème sombre, survol des services adouci.
