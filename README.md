# MG4 Urban — Engineering Mode PIN Lookup

> ☕ [Buy me a coffee](https://buymeacoffee.com/techpotato3) · [Live calculator](https://techpotatoes.github.io/mg4-urban-devmode/)

A fully client-side PIN lookup for the **2026 MG4 EV Urban** ("SWI227" platform)
engineering-mode password dialog. You supply the `CodeBook.db` from your own car,
the page decrypts all 1000 PINs **locally in your browser** — nothing is uploaded,
no server exists.

> **Use only on a vehicle you own.** Owner diagnostics and interoperability research.
> See [Warnings](#warnings) before using anything inside engineering mode.

## Background

The 2026 MG4 Urban's Android Auto projection has a known defect: the head unit
queues stale AA video frames instead of dropping them (maps/touch run 30+ seconds
behind while audio stays real-time; reported globally, wired and wireless).
Engineering mode exposes the diagnostics and the ADB toggle needed to capture
evidence — but the entry dialog asks for a PIN with no public way to obtain it,
while dealers generate PINs per-ID through MG's internal ServiceNow.

This repo documents why that wall doesn't hold:

- the password dialog shows a **random ID (1–1000)** — that's the "serial" the
  official PDF mentions, not a vehicle identifier
- the PINs are **static** and ship **inside the car**, AES-encrypted in
  `CodeBook.db` within the engineering-mode APK itself
- the AES key and IV are hardcoded in the same APK
- verification (`checkPin`) happens fully offline against that local table

## The algorithm

```
CODE[ID] = base64url( AES-128-CBC-PKCS5(
             key   = base64("U2EyMDIxaWMxMXNBMDJpYw==")   // "Sa2021ic11sA02ic"
             iv    = [32,33,17,2, 32,33,17,2, 32,33,17,2, 32,33,17,2]
             plain = reverse("AES" + PIN) ) )
checkPin(ID, typed)  ⇔  base64url(AES(reverse("AES" + typed))) == CODE[ID]
```

Recovered from `SystemSettingsManager.checkPin` and `SecureUtil` in
`engineermodeservice_ah4em_euuk_P.apk`. All 1000 PINs were decrypted and
verified 1000/1000 against the app's own check function and confirmed working
on a real vehicle. Non-user builds additionally accept the universal PIN
`!Saic1234`.

## Usage

### Web calculator
1. Get your `CodeBook.db` (see below)
2. Open the GitHub Pages site (or `index.html` locally)
3. Drop the file, type the ID shown on your car's screen, get the PIN
4. Type the PIN on the car — exact match, no retries needed (a lockout exists)

Everything runs client-side via WebCrypto. Your file and the decrypted PINs
never leave the page.

### Terminal

```bash
python3 -m pip install pycryptodome
python3 decrypt_codebook.py -a engineermodeservice.apk     # or -d CodeBook.db
cat codebook_pins.json
```

## Getting your CodeBook.db

The file is inside `engineermodeservice_ah4em_euuk_P.apk` at
`/system/priv-app/engineermodeservice_ah4em_euuk_P/` on every 2026 Urban
(identical across cars). Routes:

1. **From your own car via ADB** (engineering mode → ADB toggle → right USB port →
   accept the on-screen RSA prompt):
   ```bash
   adb pull /system/priv-app/engineermodeservice_ah4em_euuk_P/engineermodeservice_ah4em_euuk_P.apk
   unzip engineermodeservice_ah4em_euuk_P.apk assets/CodeBook.db
   ```
2. **From the public firmware share**: the mg4-forum.de community hosts the
   official "DIY Update MG4 Urban" packages (`AH4EM X1 High.7z`). Inside:
   `usb_ota_update.zip → payload.bin` — extract `system.img` with
   [payload-dumper-go](https://github.com/ssut/payload-dumper-go), then read the
   APK from the ext4 image (e.g. `debugfs` from e2fsprogs).
3. **From another unlocked owner** — the file is identical platform-wide.

Sanity check: SQLite database, table `CODEBOOK(ID, CODE)`, exactly 1000 rows, ~45 KB.

## Warnings

- Engineering mode contains **Factory Reset** and **USB upgrade** menus. A wrong
  stick or interrupted flash can freeze the head unit (recovery: disconnect the
  12 V battery). Do not experiment there casually.
- Wrong PIN attempts count toward a lockout (`EngModeAuthFailCount` /
  `AuthLockTime`). The PINs are exact — one clean entry.
- Installing an official MG update replaces the head-unit software wholesale;
  local modifications to system apps are removed by the update.
- ADB stays RSA-authenticated (`ro.adb.secure=1`) — first connection requires
  accepting a prompt on the car screen.

## Scope

- Applies to the **2026 MG4 Urban platform (SWI227)**, including AU/EU builds
  (verified on `SWI227-29176-1100R33` / `RXW_AH4EMCR_FICM_RGL8.1.1_20260306_R`).
- Older MG4s (2022–2025, SWI68/69/131/132/165) use different schemes entirely —
  see the [XDA thread](https://xdaforums.com/t/mg4-electric-aaos-9-playing-and-possibly-other-mg-models.4697712/)
  and the [community wiki](https://mg4.miraheze.org/wiki/Software_Updates).

## Credits & context

- Community research: the
  [MGEVs.com](https://www.mgevs.com/forums/mg4-ev-urban-forum.94) and
  [mg4-forum.de](https://www.mg4-forum.de) communities (the AA-lag thread,
  the DIY-update thread, and the engineering-mode discovery posts)
- Old-gen precedents this follows:
  [ADBUtil](https://github.com/lkernan/ADBUtil),
  [MG4Control](https://github.com/SliDeeN/MG4Control),
  [MG4Link](https://github.com/Skittle6938/MG4Link), and Vietina's
  [daily-password generator](https://ws2.tommasovietina.it/mg4/se/password.html)
- No MG/SAIC files are distributed in this repository — owners extract the
  codebook from their own car.

## Support & contact

Questions about the PIN for your Urban? Join the **Tech Potatoes Discord** —
**https://discord.gg/3V5dAqDPP9** → `#mg4-devmode`. Bring the ID shown on your car's screen
and your MPU version (Settings → System), and you'll get your PIN.

Scope note: the table covers the 2026 Urban platform (SWI227), verified on the R33-era
codebook (`SWI227-29176-1100R33`, FICM `RGL8.1.1_20260306`). If MG ships a new codebook in a
future update, PINs change — include your MPU software version (Settings → System) when asking.
Owners only, please — this exists so people can diagnose their own cars.

If this saved you a dealer trip, ☕ [buy me a coffee](https://buymeacoffee.com/techpotato3).

## License

MIT for the code. The algorithm and PIN table are documented for owner
diagnostics and interoperability research on vehicles you own.
