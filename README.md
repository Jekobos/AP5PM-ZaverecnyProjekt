# Shroom Clicker

Shroom Clicker je mobilní klikací hra zasazená do lesa. Klepáním na houbu hráč získává měnu Shrooms, za kterou může v obchodě kupovat vylepšení, lesní stavby a gnómy. Získané Shrooms zároveň přidávají zkušenosti (XP) potřebné k postupu na další úroveň. Gnómové a stavby přinášejí další Shrooms, dokud je aplikace aktivní.

Hosté mají postup uložený v zařízení. V záložce **Account** se hráč může zaregistrovat nebo přihlásit e-mailem a heslem a synchronizovat postup mezi zařízeními. Během hraní se změny ukládají po pěti minutách. Přihlášený hráč si může také upravit vzhled hry. Vlastní snímek hlavní houby, vybraný ze souboru nebo pořízený fotoaparátem, zůstává v zařízení. Náhradní obrázky položek obchodu se ukládají k účtu ve Firestore.

## Použité technologie

- Herní rozhraní využívá Ionic 9, Angular 22, TypeScript a SCSS.
- Capacitor 8 zajišťuje běh na Androidu a přístup k fotoaparátu. K místnímu ukládání slouží Capacitor Preferences a IndexedDB.
- Firebase Authentication spravuje uživatelské účty a Cloud Firestore uchovává herní postup a obrázky položek obchodu.
- Automatické testy běží ve Vitestu.

## Spuštění v prohlížeči

Potřebujete npm a podporovanou verzi Node.js, například Node.js 24 od verze 24.15 nebo Node.js 26. Z kořene repozitáře spusťte v PowerShellu tyto příkazy.

```powershell
npm.cmd ci
npm.cmd start
```

Hra poběží na [localhost:4200](http://localhost:4200/). Testy spustíte příkazem `npm.cmd test -- --watch=false`. Na macOS a Linuxu používejte `npm` a `npx` bez přípony `.cmd`.

## Sestavení a spuštění na Androidu

Nainstalujte Android Studio, Android SDK Platform 36 a JDK 21. Pro sestavení z terminálu nastavte `JAVA_HOME` na adresář JDK 21. V Android Studiu pro Gradle zvolte JDK 21.

Po instalaci npm závislostí spusťte z kořene repozitáře v PowerShellu následující příkazy.

```powershell
npm.cmd run build
npx.cmd cap sync android
Set-Location android
.\gradlew.bat assembleDebug
```

Výsledný instalační soubor je `android/app/build/outputs/apk/debug/app-debug.apk`. Pro odevzdání lze hru spustit na zařízení s Androidem 15 nebo novějším. K přímému spuštění z Android Studia otevřete složku `android`, vyberte zařízení nebo emulátor a stiskněte **Run**.

## Nastavení Firebase

Pro přihlášení a synchronizaci musí mít použitý Firebase projekt povolenou metodu **Email/Password** v Authentication a vytvořenou databázi Cloud Firestore. V sekci **Firestore Database → Rules** zveřejněte pravidla ze souboru `firestore.rules`. Pokud používáte vlastní Firebase projekt, nastavte jeho webovou konfiguraci před sestavením v souboru `src/environments/firebase.config.ts`. [Pravidla Firestore](firestore.rules) · [Konfigurace Firebase](src/environments/firebase.config.ts)

## Rozdělení práce

- **Jakub** připravil herní logiku pro Shrooms, XP, úrovně, obchod, stavby a gnómy. Vytvořil katalog obrázků a základ služeb pro místní ukládání, přihlašování a synchronizaci ve Firebase.
- **Robin** připravil herní obrazovku, rozhraní obchodu a účtu, animace, zvuk a práci s vlastními fotkami. Zajistil integraci výsledné hry a sestavení pro Android.

Závěrečný commit na větvi `Robin` dokončuje společnou verzi aplikace postavenou na příspěvcích obou členů.
