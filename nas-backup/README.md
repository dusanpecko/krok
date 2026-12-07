# Záloha Krok na Synology NAS

Kontajner v Container Manageri každú noc (02:30) zálohuje do `/volume1/backup/krok`:

| Čo | Kam | Ako dlho |
|---|---|---|
| Databáza Supabase (`pg_dump -Fc`) | `db/daily/`, 1. deň v mesiaci aj `db/monthly/` | 30 dní / ~13 mesiacov |
| Git repozitár | `git/krok.git` (mirror) + `git/bundles/` | bundle 30 dní |
| Supabase Storage (`banka`) | `files/supabase-storage/banka/current` | zmenené/zmazané v `archive/DÁTUM` 180 dní |
| B2 `parochia-storage-v1`, `krok-knazska-zona` | `files/b2/<bucket>/current` | ako vyššie |

Stav posledného behu: `LAST_RUN.txt`, log: `logs/backup.log`.

## Inštalácia na NAS

1. DSM → Ovládací panel → Zdieľaný priečinok → vytvor `backup`, v ňom priečinok `krok`.
   Prístup len pre administrátorov (obsahuje osobné údaje darcov a bankové výpisy).
2. Skopíruj tento priečinok (`nas-backup`) na NAS, napr. do `/volume1/docker/krok-backup`,
   vrátane `secrets/github_deploy_key` a vyplneného `.env` (podľa `.env.example`).
3. Container Manager → Projekt → Vytvoriť → cesta `/volume1/docker/krok-backup`,
   zdroj „Použiť existujúci docker-compose.yml“ → Ďalej → Hotovo (zostaví image a spustí).
4. S `RUN_ON_START=1` sa záloha spustí hneď – skontroluj `LAST_RUN.txt` a log.

Ručné spustenie: Container Manager → Kontajner → krok-backup → Terminál → `backup.sh`.

## Obnova

```bash
# databáza (do prázdnej/testovacej DB!)
pg_restore --no-owner --clean --if-exists -d "$CIEL_DB_URL" db/daily/krok-2026-12-07.dump

# git
git clone git/krok.git krok           # alebo: git clone git/bundles/krok-2026-12-07.bundle krok

# súbory späť do B2
rclone sync files/b2/parochia-storage-v1/current b2pub:parochia-storage-v1
```
