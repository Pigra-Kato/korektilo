# Korektilo — LibreOffice Writer Extension (`.oxt`)

Native Esperanto grammar checker (`XProofreader`) for **LibreOffice Writer**, designed to work alongside LibreOffice's built-in Esperanto spelling dictionary (`eo.dic`).

## Build & Install `.oxt`
Zip `description.xml`, `META-INF/manifest.xml`, and `KorektiloProofreader.py` into `Korektilo.oxt`:
```powershell
Compress-Archive -Path description.xml, META-INF, KorektiloProofreader.py -DestinationPath Korektilo.oxt -Force
```
Then open **LibreOffice Writer → Tools → Extension Manager → Add… → select `Korektilo.oxt`** and restart LibreOffice.
