# Djatigui — serveur avec paiement mobile money

Application de réservation de logements au Mali, avec paiement **Orange Money**, **Moov Money** et **carte bancaire** via CinetPay.

Aucune dépendance à installer : il faut seulement **Node.js 22.13 ou plus récent**.

## Ce qui change par rapport au prototype

- Les données sont sur **ton serveur** (base SQLite dans `data/`), plus dans Claude.
- **Vrai paiement** : le voyageur est redirigé vers la page CinetPay, valide sur son téléphone (OTP Orange Money ou code secret Moov), et la réservation n'est confirmée **que** quand CinetPay le confirme au serveur.
- **Double réservation impossible** : la base refuse deux réservations sur la même nuit.
- Les dates restent bloquées **20 minutes** pendant le paiement, puis sont libérées si le client n'a pas payé.
- L'**hôte voit le nom et le téléphone** du voyageur pour les réservations confirmées (c'est le serveur qui contrôle qui voit quoi).
- Annulation par le voyageur → si elle était payée, elle apparaît **« À rembourser »** dans ta Modération.
- Modération protégée par mot de passe : `https://ton-site/#admin`.
- Espace annonceur : `https://ton-site/#annonceur` (lien discret en bas de l'accueil).

## Tester sur ton ordinateur (5 minutes)

```bash
cp .env.example .env        # puis mets BASE_URL=http://localhost:3000 et un ADMIN_TOKEN
npm start
```

Ouvre http://localhost:3000. En mode `mock`, le paiement passe par une page de test avec deux boutons « Valider » / « Refuser » : aucun argent n'est débité.

## Passer aux vrais paiements

1. **Ouvrir un compte marchand CinetPay** (cinetpay.com) pour le Mali. Prévois les documents de ton entreprise (RCCM, NIF, pièce d'identité du gérant, RIB). La validation prend quelques jours.
2. Dans le back-office CinetPay, récupère **API key**, **Site ID** et **Secret key** (cette dernière sert à vérifier que les notifications viennent bien de CinetPay).
3. Dans `.env` : `CINETPAY_MODE=live` et les trois clés.
4. `BASE_URL` doit être ton adresse **https** publique : CinetPay appelle `BASE_URL/api/payments/notify` à chaque paiement.
5. Fais un vrai paiement de petit montant pour vérifier, puis rembourse-le depuis le back-office.

Frais indicatifs annoncés publiquement : environ 2,5 % + 100 FCFA par transaction (à confirmer dans ton contrat). Limites mobile money au Mali : 100 à 1 500 000 FCFA par paiement ; au-delà, l'appli propose le paiement sur place.

Wave n'est pas branché : CinetPay ne le propose pas pour le Mali. On pourra l'ajouter avec un compte Wave Business séparé si besoin.

## Mettre en ligne

N'importe quel hébergeur Node.js avec un **disque persistant** convient (un VPS, Railway, Render avec disque, etc.) :

- Commande de démarrage : `npm start`
- Variables : celles de `.env.example`
- `DB_PATH` doit pointer vers le disque persistant, sinon les données sont perdues à chaque redémarrage
- Mets le site derrière **https** (obligatoire pour CinetPay)
- **Sauvegarde** le fichier `data/djatigui.db` chaque jour

## Remboursements

Les remboursements se font depuis le back-office CinetPay. Ensuite, clique « Marquer remboursée » dans la Modération.

## Limites connues

- L'annonceur et le voyageur sont reconnus par leur **téléphone** (une clé enregistrée dans le navigateur), pas par un compte avec mot de passe. Un voyageur peut retrouver une réservation sur un autre téléphone avec son code + son numéro. Les comptes par SMS (code OTP) sont la prochaine étape logique.
- Pas d'envoi automatique de SMS de confirmation (prévoir l'API SMS d'Orange ou un fournisseur local).
- Le reversement aux hôtes (leur part après tes 3 %) est manuel pour l'instant.
