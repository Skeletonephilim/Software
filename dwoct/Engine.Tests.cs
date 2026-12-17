using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Dwoct
{
    static class TrainerTests
    {
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int ParryProbe();
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate float GainProbe(float amount);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void ItemProbe(int item);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void ItemSetProbe(int item, int count);
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void ItemMarkerProbe(IntPtr battle, long slot);
        static int passed;

        static void Check(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException("FAIL: " + message);
            Console.WriteLine("PASS: " + message);
            passed++;
        }

        static void Put(long address, byte[] code) { Marshal.Copy(code, 0, (IntPtr)address, code.Length); }

        static void TestCaves()
        {
            using (Process process = Process.GetCurrentProcess())
            {
                IntPtr memory = Native.VirtualAllocEx(process.Handle, IntPtr.Zero, (UIntPtr)4096, 0x3000, 0x40);
                if (memory == IntPtr.Zero) throw new InvalidOperationException("Cannot allocate the isolated native-code fixture.");
                long baseAddress = memory.ToInt64();
                try
                {
                    for (int timing = 0; timing <= 1; timing++)
                        for (int blocking = 0; blocking <= 1; blocking++)
                        {
                            var wrapper = new List<byte>(Hooks.Hex("41 56 41 B1 00 41 B6 00 45 84 C9"));
                            wrapper[4] = (byte)timing;
                            wrapper[7] = (byte)blocking;
                            wrapper.AddRange(Hooks.Jump(baseAddress + wrapper.Count, baseAddress + 64, 5));
                            Put(baseAddress, wrapper.ToArray());
                            Put(baseAddress + 64, Hooks.Parry(baseAddress + 64, baseAddress + 256, baseAddress + 272));
                            Put(baseAddress + 256, Hooks.Hex("B8 01 00 00 00 41 5E C3"));
                            Put(baseAddress + 272, Hooks.Hex("33 C0 41 5E C3"));
                            if (!Native.FlushInstructionCache(process.Handle, memory, (UIntPtr)4096))
                                throw new InvalidOperationException("Cannot flush the test fixture.");
                            var run = (ParryProbe)Marshal.GetDelegateForFunctionPointer(memory, typeof(ParryProbe));
                            Check(run() == ((timing != 0 || blocking != 0) ? 1 : 0),
                                "Native parry branch: timing=" + timing + ", blocking=" + blocking);
                        }

                    var gainWrapper = new List<byte>(Hooks.Hex("0F 28 C8 0F 57 DB 49 BA"));
                    gainWrapper.AddRange(BitConverter.GetBytes(baseAddress + 1024));
                    gainWrapper.AddRange(Hooks.Jump(baseAddress + gainWrapper.Count, baseAddress + 64, 5));
                    Put(baseAddress, gainWrapper.ToArray());
                    Put(baseAddress + 64, Hooks.Bravery(baseAddress + 64, baseAddress + 512, baseAddress + 256));
                    Put(baseAddress + 256, Hooks.Hex("0F 28 C1 C3"));
                    Put(baseAddress + 512, BitConverter.GetBytes(3f));
                    Put(baseAddress + 1024 + 0x10, BitConverter.GetBytes(baseAddress + 1536));
                    Put(baseAddress + 1024 + 0x70, BitConverter.GetBytes(100f));
                    Put(baseAddress + 1536 + 0x2C, BitConverter.GetBytes(0));
                    if (!Native.FlushInstructionCache(process.Handle, memory, (UIntPtr)4096))
                        throw new InvalidOperationException("Cannot flush the test fixture.");
                    var gain = (GainProbe)Marshal.GetDelegateForFunctionPointer(memory, typeof(GainProbe));
                    Check(gain(5) == 115, "Native bravery gain multiplies a positive player gain");
                    Check(gain(-20) == 80, "Native bravery gain does not multiply spending or losses");
                    Check(gain(0) == 100, "Native bravery gain leaves zero unchanged");
                    Put(baseAddress + 1536 + 0x2C, BitConverter.GetBytes(1));
                    Check(gain(5) == 105, "Native bravery gain leaves other characters unchanged");
                    Put(baseAddress + 1024 + 0x10, BitConverter.GetBytes(0L));
                    Check(gain(5) == 105, "Native bravery gain handles an absent owner");
                }
                finally
                {
                    if (!Native.VirtualFreeEx(process.Handle, memory, UIntPtr.Zero, 0x8000))
                        throw new InvalidOperationException("Cannot release the test fixture.");
                }
            }
        }

        static object Field(object value, string name)
        {
            return value.GetType().GetField(name, BindingFlags.NonPublic | BindingFlags.Instance).GetValue(value);
        }

        static void VisionFixture()
        {
            IntPtr memory = Marshal.AllocHGlobal(4096);
            long start = memory.ToInt64(), module = start - 0x3C163A0;
            try
            {
                Marshal.Copy(new byte[4096], 0, memory, 4096);
                Put(start, BitConverter.GetBytes(start + 0x100));
                Put(start + 0x1F8, BitConverter.GetBytes(start + 0x200));
                Put(start + 0x200, BitConverter.GetBytes(module + 0x33EA8F8));
                Put(start + 0x208, BitConverter.GetBytes(start + 0x300));
                Put(start + 0x300, BitConverter.GetBytes(start + 0x400));
                Put(start + 0x308, BitConverter.GetBytes(1L));
                Put(start + 0x400, BitConverter.GetBytes(start + 0x500));
                Put(start + 0x520, Hooks.Hex("A5 5A 4F 00 A5 5A"));
                Console.WriteLine(start);
                Console.ReadLine();
            }
            finally { Marshal.FreeHGlobal(memory); }
        }

        static void RejectAddition(Trainer trainer, int amount, string message)
        {
            bool rejected = false;
            try { trainer.AddVisionPoints(amount); }
            catch (ArgumentOutOfRangeException) { rejected = true; }
            catch (InvalidOperationException) { rejected = true; }
            Check(rejected, message);
        }

        static void TestVisionPoints()
        {
            var startInfo = new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, "--vision-fixture") {
                UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true, CreateNoWindow = true
            };
            using (Process fixture = Process.Start(startInfo))
            {
                try
                {
                    long start = long.Parse(fixture.StandardOutput.ReadLine());
                    using (var trainer = new Trainer())
                    {
                        trainer.Game.Process = Process.GetProcessById(fixture.Id);
                        trainer.Game.Handle = Native.OpenProcess(0xC38, false, fixture.Id);
                        Check(trainer.Game.Handle != IntPtr.Zero, "Open isolated Vision-points fixture");
                        trainer.Game.Base = start - 0x3C163A0;
                        trainer.VisionSupported = true;
                        Check(trainer.VisionPointsAddress() == start + 0x522, "Resolve Vision points through the save-data pointer chain");
                        Check(trainer.AddVisionPoints(1) == 80, "Add the minimum amount to existing points");
                        Check(trainer.AddVisionPoints(999) == 1079, "Add the maximum amount instead of replacing the total");
                        Check(Game.Equal(trainer.Game.Read(start + 0x520, 6), Hooks.Hex("A5 5A 37 04 A5 5A")),
                            "Point additions preserve neighboring save fields");
                        using (var form = new TrainerForm())
                        {
                            ((Trainer)Field(form, "trainer")).Dispose();
                            typeof(TrainerForm).GetField("trainer", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(form, trainer);
                            typeof(TrainerForm).GetMethod("Availability", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(form, new object[] { true });
                            ((NumericUpDown)Field(form, "visionAmount")).Value = 7;
                            typeof(Button).GetMethod("OnClick", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(
                                (Button)Field(form, "addVision"), new object[] { EventArgs.Empty });
                            Check(BitConverter.ToUInt16(trainer.Game.Read(start + 0x522, 2), 0) == 1086 &&
                                ((Label)Field(form, "visionValue")).Text.Contains("1086"),
                                "The Add button adds the selected amount once and displays the new total");
                        }
                        RejectAddition(trainer, 0, "Reject zero-point additions");
                        RejectAddition(trainer, 1000, "Reject additions above 999");
                        trainer.Game.Write(start + 0x522, BitConverter.GetBytes((ushort)65534));
                        RejectAddition(trainer, 2, "Reject point-total overflow");
                        Check(BitConverter.ToUInt16(trainer.Game.Read(start + 0x522, 2), 0) == 65534,
                            "Rejected additions do not alter points");
                        trainer.Game.Write(start + 0x400, BitConverter.GetBytes(start + 0x600));
                        trainer.Game.Write(start + 0x622, BitConverter.GetBytes((ushort)21));
                        Check(trainer.AddVisionPoints(9) == 30, "Resolve the current save record again after relocation");
                        Check(BitConverter.ToUInt16(trainer.Game.Read(start + 0x522, 2), 0) == 65534,
                            "Relocated additions do not write to the old record");
                        trainer.Game.Write(start + 0x308, BitConverter.GetBytes(0L));
                        RejectAddition(trainer, 1, "Do not add points when the save is unloaded");
                    }
                }
                finally
                {
                    fixture.StandardInput.WriteLine();
                    if (!fixture.WaitForExit(5000)) throw new InvalidOperationException("The Vision fixture did not exit.");
                }
            }
        }

        static void ItemsFixture()
        {
            using (Process process = Process.GetCurrentProcess())
            {
                IntPtr memory = Native.VirtualAllocEx(process.Handle, IntPtr.Zero, (UIntPtr)0x4000000, 0x2000, 1);
                if (memory == IntPtr.Zero) throw new InvalidOperationException("Cannot reserve the item fixture.");
                long module = memory.ToInt64();
                try
                {
                    foreach (int page in new[] { 0x1000, 0x2000, 0x3000, 0x193000, 0x3A6000, 0xAB7000, 0x3C16000 })
                        if (Native.VirtualAllocEx(process.Handle, (IntPtr)(module + page), (UIntPtr)4096, 0x1000, 0x40) == IntPtr.Zero)
                            throw new InvalidOperationException("Cannot commit an item fixture page.");
                    Put(module + 0x3C163A0, BitConverter.GetBytes(module + 0x1100));
                    Put(module + 0x1168, BitConverter.GetBytes(module + 0x1200));
                    Put(module + 0x1208, BitConverter.GetBytes(module + 0x1300));
                    Put(module + 0x1300, BitConverter.GetBytes(module + 0x1400));
                    Put(module + 0x1308, BitConverter.GetBytes(100L));
                    for (int i = 0; i < 100; i++)
                        Put(module + 0x1400 + i * 8, BitConverter.GetBytes(module + 0x1800 + i * 3));
                    Put(module + 0x1800 + 23 * 3, Hooks.Hex("04 01 00"));
                    Put(module + 0x1800 + 4 * 3, Hooks.Hex("09 01 00"));
                    Console.WriteLine(module);
                    string command;
                    while ((command = Console.ReadLine()) != null && command != "exit")
                    {
                        string[] parts = command.Split(' ');
                        int item = int.Parse(parts[1]);
                        if (parts[0] == "remove" || parts[0] == "result")
                        {
                            long entry = module + (parts[0] == "remove" ? 0xAB7560 : 0x3000);
                            ((ItemProbe)Marshal.GetDelegateForFunctionPointer((IntPtr)entry, typeof(ItemProbe)))(item);
                        }
                        else if (parts[0] == "set")
                            ((ItemSetProbe)Marshal.GetDelegateForFunctionPointer((IntPtr)(module + 0xAB73B0), typeof(ItemSetProbe)))(item, int.Parse(parts[2]));
                        else if (parts[0] == "mark")
                            ((ItemMarkerProbe)Marshal.GetDelegateForFunctionPointer((IntPtr)(module + 0x3040), typeof(ItemMarkerProbe)))((IntPtr)(module + 0x2000), item);
                        else throw new InvalidOperationException("Unknown item fixture command.");
                        Console.WriteLine("OK");
                    }
                }
                finally
                {
                    if (!Native.VirtualFreeEx(process.Handle, memory, UIntPtr.Zero, 0x8000))
                        throw new InvalidOperationException("Cannot release the item fixture.");
                }
            }
        }

        static void FixtureCommand(Process fixture, string command)
        {
            fixture.StandardInput.WriteLine(command);
            if (fixture.StandardOutput.ReadLine() != "OK") throw new InvalidOperationException("Item fixture failed: " + command);
        }

        static void AddCall(List<byte> code, long address, long target)
        {
            byte[] call = Hooks.Jump(address + code.Count, target, 5);
            call[0] = 0xE8;
            code.AddRange(call);
        }

        static void TestConsumables(Game source)
        {
            var startInfo = new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, "--items-fixture") {
                UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true, CreateNoWindow = true
            };
            using (Process fixture = Process.Start(startInfo))
            {
                try
                {
                    long module = long.Parse(fixture.StandardOutput.ReadLine());
                    using (var trainer = new Trainer())
                    {
                        trainer.Game.Process = Process.GetProcessById(fixture.Id);
                        trainer.Game.Handle = Native.OpenProcess(0xC38, false, fixture.Id);
                        Check(trainer.Game.Handle != IntPtr.Zero, "Open isolated consumable fixture");
                        trainer.Game.Base = module;
                        trainer.ItemsSupported = true;
                        foreach (int[] range in new[] { new[] { 0x3A63EC, 0x97 }, new[] { 0xAB7560, 0xAE }, new[] { 0xAB73B0, 0x67 } })
                            trainer.Game.Write(module + range[0], source.Read(source.Base + range[0], range[1]));
                        trainer.Game.Write(module + 0x3A6483, Hooks.Hex("C3"));
                        foreach (CodeChange patch in Hooks.ItemPatches)
                            trainer.Game.Write(module + patch.Address, patch.Before);
                        trainer.Game.Write(module + 0x193852, Hooks.Hex("C3"));
                        trainer.Game.Write(module + 0x193A29, Hooks.Hex("C3"));
                        var result = new List<byte>(Hooks.Hex("41 57 45 33 FF 44 8B D9"));
                        AddCall(result, module + 0x3000, module + 0x3A63EC);
                        result.AddRange(Hooks.Hex("41 5F C3"));
                        trainer.Game.Write(module + 0x3000, result.ToArray());
                        var markers = new List<byte>(Hooks.Hex("56 57 48 8B F1 48 8B FA"));
                        AddCall(markers, module + 0x3040, module + 0x193847);
                        markers.AddRange(Hooks.Hex("48 8B C7"));
                        AddCall(markers, module + 0x3040, module + 0x193A1E);
                        markers.AddRange(Hooks.Hex("5F 5E C3"));
                        trainer.Game.Write(module + 0x3040, markers.ToArray());
                        if (!Native.FlushInstructionCache(trainer.Game.Handle, IntPtr.Zero, UIntPtr.Zero))
                            throw new InvalidOperationException("Cannot flush the item fixture.");
                        long panacea = module + 0x1800 + 23 * 3, strength = module + 0x1800 + 4 * 3;
                        long slots = module + 0x29A4;
                        FixtureCommand(fixture, "remove 23");
                        Check(trainer.Game.Read(panacea, 1)[0] == 3, "Original item removal consumes a four-item stack");
                        FixtureCommand(fixture, "result 23");
                        Check(trainer.Game.Read(panacea, 1)[0] == 2, "Original battle-result code deducts stock");
                        FixtureCommand(fixture, "mark 0");
                        Check(trainer.Game.Int32(slots) == -1, "Original battle-use code marks a slot unavailable");
                        FixtureCommand(fixture, "set 23 4");
                        trainer.Game.Write(slots, BitConverter.GetBytes(23));
                        trainer.Game.Write(slots + 4, BitConverter.GetBytes(4));
                        trainer.SetItems(true);
                        for (int i = 0; i < 3; i++)
                        {
                            FixtureCommand(fixture, "remove 23");
                            FixtureCommand(fixture, "result 23");
                            FixtureCommand(fixture, "remove 4");
                            FixtureCommand(fixture, "result 4");
                            FixtureCommand(fixture, "mark 0");
                            FixtureCommand(fixture, "mark 1");
                        }
                        Check(trainer.Game.Read(panacea, 1)[0] == 4 && trainer.Game.Read(strength, 1)[0] == 9,
                            "Repeated consumption preserves both four-item and nine-item stacks");
                        Check(trainer.Game.Int32(slots) == 23 && trainer.Game.Int32(slots + 4) == 4,
                            "Both battle-use paths preserve equipped slots for repeated use");
                        Check(Game.Equal(trainer.Game.Read(panacea + 1, 2), Hooks.Hex("01 00")) &&
                            Game.Equal(trainer.Game.Read(module + 0x1800, 3), new byte[3]),
                            "Item protection does not change ownership, other flags, or empty stacks");
                        FixtureCommand(fixture, "set 23 6");
                        Check(trainer.Game.Read(panacea, 1)[0] == 6, "Normal inventory gains still work while protection is enabled");
                        FixtureCommand(fixture, "set 23 1");
                        FixtureCommand(fixture, "remove 23");
                        FixtureCommand(fixture, "result 23");
                        Check(trainer.Game.Read(panacea, 1)[0] == 1, "The final owned item is not consumed");
                        trainer.SetItems(false);
                        foreach (CodeChange patch in Hooks.ItemPatches)
                            Check(trainer.Game.Matches(patch.Address, patch.Before), "Disabling items restores code at " + patch.Address.ToString("X"));
                        FixtureCommand(fixture, "remove 23");
                        Check(trainer.Game.Read(panacea, 1)[0] == 0, "Normal consumption returns when protection is disabled");
                        trainer.SetItems(true);
                        FixtureCommand(fixture, "remove 23");
                        FixtureCommand(fixture, "result 23");
                        Check(trainer.Game.Read(panacea, 1)[0] == 0, "Protection does not generate an item from an empty stack");
                    }
                    foreach (CodeChange patch in Hooks.ItemPatches)
                    {
                        byte[] bytes = new byte[patch.Before.Length];
                        IntPtr count;
                        Check(Native.ReadProcessMemory(fixture.Handle, (IntPtr)(module + patch.Address), bytes, (IntPtr)bytes.Length, out count) &&
                            count.ToInt64() == bytes.Length && Game.Equal(bytes, patch.Before),
                            "Closing the trainer restores item code at " + patch.Address.ToString("X"));
                    }
                }
                finally
                {
                    if (!fixture.HasExited)
                    {
                        fixture.StandardInput.WriteLine("exit");
                        if (!fixture.WaitForExit(5000)) throw new InvalidOperationException("The item fixture did not exit.");
                    }
                }
            }
        }

        static void TestLiveItems()
        {
            using (var trainer = new Trainer())
            {
                Check(trainer.Connect() && trainer.ItemsSupported, "Live consumable patch sites are compatible");
                long root = trainer.Game.Pointer(trainer.Game.Base + 0x3C163A0);
                long group = trainer.Game.Pointer(root + 0x68);
                long list = trainer.Game.Pointer(group + 8);
                Check(trainer.Game.Pointer(list + 8) == 100, "Live consumable inventory has the expected record count");
                long entries = trainer.Game.Pointer(list);
                var addresses = new List<long>();
                var before = new List<byte[]>();
                for (int i = 0; i < 100; i++)
                {
                    long record = trainer.Game.Pointer(entries + i * 8);
                    addresses.Add(record);
                    before.Add(trainer.Game.Read(record, 3));
                }
                trainer.SetItems(true);
                foreach (CodeChange patch in Hooks.ItemPatches)
                    Check(trainer.Game.Matches(patch.Address, patch.After), "Live item patch installed at " + patch.Address.ToString("X"));
                trainer.SetItems(false);
                foreach (CodeChange patch in Hooks.ItemPatches)
                    Check(trainer.Game.Matches(patch.Address, patch.Before), "Live item patch restored at " + patch.Address.ToString("X"));
                for (int i = 0; i < addresses.Count; i++)
                    if (!Game.Equal(trainer.Game.Read(addresses[i], 3), before[i]))
                        throw new InvalidOperationException("Live consumable record " + i + " changed during the patch check.");
                Check(true, "Installing and removing protection leaves all 100 live item records unchanged");
            }
        }

        static void TestLive(bool write)
        {
            using (var trainer = new Trainer())
            {
                Check(trainer.Connect(), "Attach to the running game");
                Console.WriteLine(trainer.Compatibility);
                Check(trainer.VisionSupported && trainer.VisionPointsAddress() != 0,
                    "Resolve live Vision points using the verified save-data accessor");
                Console.WriteLine("Vision points=" + BitConverter.ToUInt16(trainer.Game.Read(trainer.VisionPointsAddress(), 2), 0));
                Check(trainer.StatsSupported && trainer.BraverySupported && trainer.ParrySupported && trainer.ItemsSupported,
                    "All feature-specific fingerprints match this executable");
                TestConsumables(trainer.Game);
                long stats = trainer.PlayerStats();
                if (write) Check(stats != 0, "Resolve the current player without the old Hero hook");
                if (stats != 0)
                {
                float attack = trainer.Game.Float(stats + 0x118), defense = trainer.Game.Float(stats + 0x11C);
                Console.WriteLine("Live native attack=" + attack + ", defense=" + defense);
                if (write)
                {
                    trainer.UpdateStats(2, 3);
                    Check(trainer.Game.Float(stats + 0x118) == attack * 2 && trainer.Game.Float(stats + 0x11C) == defense * 3,
                        "Live attack and defense receive the selected multipliers");
                    trainer.UpdateStats(3, 2);
                    Check(trainer.Game.Float(stats + 0x118) == attack * 3 && trainer.Game.Float(stats + 0x11C) == defense * 2,
                        "Changing multipliers does not compound them");
                    trainer.UpdateStats(1, 1);
                    Check(trainer.Game.Float(stats + 0x118) == attack && trainer.Game.Float(stats + 0x11C) == defense,
                        "x1 restores the native player stats");
                    trainer.SetBravery(3);
                    Check(trainer.BraveryEnabled && trainer.Game.Read(trainer.Game.Base + 0x11A5E6, 1)[0] == 0xE9,
                        "Live bravery hook installs safely");
                    trainer.SetBravery(10);
                    trainer.SetBravery(1);
                    Check(trainer.Game.Matches(0x11A5E6, Hooks.BraveryOriginal), "x1 restores the original bravery code");
                    trainer.SetParry(true);
                    Check(trainer.ParryEnabled && trainer.Game.Read(trainer.Game.Base + 0x11F2D1, 1)[0] == 0xE9,
                        "Live block-gated parry hook installs safely");
                    trainer.SetParry(false);
                    Check(trainer.Game.Matches(0x11F2D1, Hooks.ParryOriginal), "Disabling parry restores its original code");
                    trainer.SetItems(true);
                    Check(trainer.Game.Matches(0x193847, Hooks.Nops(11)) && trainer.Game.Matches(0x193A1E, Hooks.Nops(11)),
                        "Item reuse disables both per-battle used-item stores");
                    trainer.SetItems(false);
                    Check(trainer.Game.Matches(0x193847, Hooks.ItemOriginalA) && trainer.Game.Matches(0x193A1E, Hooks.ItemOriginalB),
                        "Disabling item reuse restores both original stores");
                }
                }
                else Console.WriteLine("No battle player is loaded; live combat writes were not requested.");
            }
            using (var form = new TrainerForm())
            {
                try
                {
                    typeof(TrainerForm).GetMethod("Tick", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(form, new object[] { null, EventArgs.Empty });
                    Check(((Label)Field(form, "status")).Text.Contains("Connected"), "UI reports the detected game");
                    var controller = (Trainer)Field(form, "trainer");
                    Check(((TrackBar)Field(form, "attack")).Enabled && ((CheckBox)Field(form, "parry")).Enabled &&
                        ((CheckBox)Field(form, "items")).Enabled, "Supported controls are enabled");
                    var amount = (NumericUpDown)Field(form, "visionAmount");
                    Check(amount.Minimum == 1 && amount.Maximum == 999 && ((Button)Field(form, "addVision")).Enabled,
                        "Vision amount selector accepts 1 through 999 and the Add button is available");
                    controller.StatsSupported = false;
                    typeof(TrainerForm).GetMethod("Availability", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(form, new object[] { true });
                    Check(!((TrackBar)Field(form, "attack")).Enabled && ((CheckBox)Field(form, "parry")).Enabled &&
                        ((CheckBox)Field(form, "items")).Enabled && ((Button)Field(form, "addVision")).Enabled,
                        "A missing stat feature does not disable independent features");
                }
                finally { ((Trainer)Field(form, "trainer")).Dispose(); }
            }
        }

        [STAThread]
        static int Main(string[] args)
        {
            try
            {
                if (args.Length != 0 && args[0] == "--vision-fixture") { VisionFixture(); return 0; }
                if (args.Length != 0 && args[0] == "--items-fixture") { ItemsFixture(); return 0; }
                TestCaves();
                TestVisionPoints();
                if (args.Length != 0) TestLive(args[0] == "--live-write");
                if (args.Length != 0 && args[0] == "--live-items") TestLiveItems();
                Console.WriteLine(passed + " checks passed.");
                return 0;
            }
            catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
        }
    }
}
