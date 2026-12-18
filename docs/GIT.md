# Intégrer ces changements dans votre dépôt GitHub (sans toucher à `main`)
Je n'ai pas accès à votre compte GitHub : rien n'a été poussé.
```bash
git clone https://github.com/Serge881/educi.git && cd educi
git checkout -b feature/educi-professional
git am ../patches/*.patch        # rejoue mes commits un par un
git push -u origin feature/educi-professional
```
Puis ouvrir une « Pull request » sur GitHub, relire, et fusionner quand vous êtes prêt. `main` et le site publié restent inchangés jusque-là.
Si `git am` signale un conflit (votre `main` a changé), copiez simplement le contenu du dossier du zip.
