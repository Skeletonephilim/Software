# dwoct

Windows x64 trainer for **DYNASTY WARRIORS: ORIGINS**, executable version
**1.0.1.2**. This is the working Windows build 6.

## Features

- Bravery regeneration/gain, attack, and defense multipliers from x1 to x10.
  Bravery scaling affects positive player gains, not spending.
- Perfect parry while blocking, without disabling genuine timed parries.
- Unlimited consumables: preserve existing bag quantities and reuse equipped
  items within the same battle. Enable this before using an item. It does not
  grant missing items or restore slots already spent before enabling it.
- Add Vision Skill Points: add a selected amount from 1 to 999 per click.

## Run

Download `dwoct.exe` from this folder using GitHub's **Download raw file** button.
Run it on Windows and allow the administrator prompt. Cheat Engine is not
required. The app needs the .NET Framework 4.x Windows desktop runtime.

Start the game and load your save. dwoct connects automatically; multipliers
start at x1 and toggles start off. Unsupported or modified game code disables
the affected feature rather than guessing addresses.

Create a shortcut to `dwoct.exe` and pin it to the taskbar if desired.
Keep the executable at that location so the shortcut remains valid.

Close dwoct normally to restore its combat patches and stat multipliers.
Added Vision points are **not** reverted when dwoct closes; the game controls
when save data is written. Back up saves before using trainers.
Do not run another trainer against the same code at the same time.

## Build from source

The source uses C# and Windows Forms, with no external packages.
On 64-bit Windows with the .NET Framework C# compiler installed:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
```

The executable is written beside the sources. Close any running copy before
rebuilding it.

To also compile and run the isolated native-hook and Vision-point tests:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -Test
```

Those tests do not require a running game. Additional item-consumption tests
copy the running game's relevant instructions into an isolated fixture process:
close dwoct, leave a save loaded in the supported game, and run
`.\trainer-tests.exe --live-read`. This reads the game without installing hooks
or changing its inventory. Repeated consumable use was also confirmed in actual
gameplay for this build.

No game executable, save files, Cheat Engine table, or memory dumps are included.
