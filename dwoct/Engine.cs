using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace Dwoct
{
    static class Native
    {
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern IntPtr OpenProcess(uint rights, bool inherit, int id);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool ReadProcessMemory(IntPtr handle, IntPtr address, byte[] data, IntPtr length, out IntPtr read);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool WriteProcessMemory(IntPtr handle, IntPtr address, byte[] data, IntPtr length, out IntPtr written);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool VirtualProtectEx(IntPtr handle, IntPtr address, UIntPtr length, uint protection, out uint previous);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern IntPtr VirtualAllocEx(IntPtr handle, IntPtr address, UIntPtr length, uint type, uint protection);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool VirtualFreeEx(IntPtr handle, IntPtr address, UIntPtr length, uint type);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool FlushInstructionCache(IntPtr handle, IntPtr address, UIntPtr length);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern IntPtr OpenThread(uint rights, bool inherit, int id);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetThreadContext(IntPtr thread, IntPtr context);
        [DllImport("ntdll.dll")] internal static extern int NtSuspendProcess(IntPtr process);
        [DllImport("ntdll.dll")] internal static extern int NtResumeProcess(IntPtr process);
    }

    sealed class CodeChange
    {
        internal long Address;
        internal byte[] Before, After;
        internal CodeChange(long address, byte[] before, byte[] after)
        {
            if (before.Length != after.Length) throw new ArgumentException("Patch lengths differ.");
            Address = address; Before = before; After = after;
        }
    }

    sealed class Game : IDisposable
    {
        internal IntPtr Handle;
        internal Process Process;
        internal long Base;
        internal string Version;
        internal bool Alive { get { return Process != null && !Process.HasExited; } }

        internal bool Attach()
        {
            Dispose();
            Process[] found = System.Diagnostics.Process.GetProcessesByName("DWORIGINS");
            if (found.Length == 0) return false;
            if (found.Length != 1) throw new InvalidOperationException("More than one DWORIGINS process is running.");
            Process = found[0];
            Handle = Native.OpenProcess(0xC38, false, Process.Id);
            if (Handle == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot open the game.");
            Base = Process.MainModule.BaseAddress.ToInt64();
            Version = Process.MainModule.FileVersionInfo.FileVersion;
            return true;
        }

        internal byte[] Read(long address, int length)
        {
            byte[] data = new byte[length];
            IntPtr count;
            if (!Native.ReadProcessMemory(Handle, (IntPtr)address, data, (IntPtr)length, out count) ||
                count.ToInt64() != length)
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot read game memory at " + address.ToString("X") + ".");
            return data;
        }

        internal long Pointer(long address) { return BitConverter.ToInt64(Read(address, 8), 0); }
        internal int Int32(long address) { return BitConverter.ToInt32(Read(address, 4), 0); }
        internal float Float(long address) { return BitConverter.ToSingle(Read(address, 4), 0); }
        internal void Float(long address, float value) { Write(address, BitConverter.GetBytes(value)); }
        internal bool Matches(long rva, byte[] expected) { return Equal(Read(Base + rva, expected.Length), expected); }
        internal static bool Equal(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
            return true;
        }

        internal void Write(long address, byte[] data)
        {
            IntPtr count;
            if (!Native.WriteProcessMemory(Handle, (IntPtr)address, data, (IntPtr)data.Length, out count) ||
                count.ToInt64() != data.Length)
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot write game memory at " + address.ToString("X") + ".");
        }

        void WriteCode(long address, byte[] data)
        {
            uint previous;
            if (!Native.VirtualProtectEx(Handle, (IntPtr)address, (UIntPtr)data.Length, 0x40, out previous))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot unlock the code page.");
            try
            {
                Write(address, data);
                if (!Native.FlushInstructionCache(Handle, (IntPtr)address, (UIntPtr)data.Length))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot flush the instruction cache.");
            }
            finally
            {
                uint ignored;
                if (!Native.VirtualProtectEx(Handle, (IntPtr)address, (UIntPtr)data.Length, previous, out ignored))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot restore the code-page protection.");
            }
        }

        internal long AllocateNear()
        {
            for (long offset = 0x10000; offset < 0x70000000; offset += 0x10000)
            {
                foreach (long address in new[] { Base - offset, Base + offset })
                {
                    if (address < 0x10000) continue;
                    IntPtr allocation = Native.VirtualAllocEx(Handle, (IntPtr)address, (UIntPtr)4096, 0x3000, 0x40);
                    if (allocation != IntPtr.Zero) return allocation.ToInt64();
                }
            }
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot allocate nearby hook memory.");
        }

        internal void Free(long address)
        {
            if (!Native.VirtualFreeEx(Handle, (IntPtr)address, UIntPtr.Zero, 0x8000))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot release hook memory.");
        }

        bool ThreadsOutside(IList<CodeChange> changes, long cave)
        {
            Process.Refresh();
            foreach (ProcessThread thread in Process.Threads)
            {
                IntPtr handle = Native.OpenThread(0x48, false, thread.Id);
                if (handle == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot inspect a suspended game thread.");
                IntPtr allocation = Marshal.AllocHGlobal(1248);
                try
                {
                    IntPtr context = (IntPtr)((allocation.ToInt64() + 15) & ~15L);
                    Marshal.Copy(new byte[1232], 0, context, 1232);
                    Marshal.WriteInt32(context, 0x30, 0x100001);
                    if (!Native.GetThreadContext(handle, context))
                        throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot read a suspended thread context.");
                    long ip = Marshal.ReadInt64(context, 0xF8);
                    if (cave != 0 && ip >= cave && ip < cave + 4096) return false;
                    foreach (CodeChange change in changes)
                        if (ip >= change.Address && ip < change.Address + change.Before.Length) return false;
                }
                finally { Marshal.FreeHGlobal(allocation); Native.CloseHandle(handle); }
            }
            return true;
        }

        // A suspended thread must not resume in the middle of a replaced instruction or a removed cave.
        internal void ChangeCode(IList<CodeChange> changes, long cave)
        {
            for (int attempt = 0; attempt < 100; attempt++)
            {
                int status = Native.NtSuspendProcess(Handle);
                if (status != 0) throw new InvalidOperationException("Cannot pause game threads (NTSTATUS " + status.ToString("X8") + ").");
                try
                {
                    if (ThreadsOutside(changes, cave))
                    {
                        foreach (CodeChange change in changes)
                            if (!Equal(Read(change.Address, change.Before.Length), change.Before))
                                throw new InvalidOperationException("Code changed at " + change.Address.ToString("X") + ". Disable other trainers and restart the game.");
                        var started = new List<CodeChange>();
                        try
                        {
                            foreach (CodeChange change in changes)
                            {
                                started.Add(change);
                                WriteCode(change.Address, change.After);
                                if (!Equal(Read(change.Address, change.After.Length), change.After))
                                    throw new InvalidOperationException("The code patch could not be verified.");
                            }
                        }
                        catch (Exception original)
                        {
                            var failures = new List<Exception> { original };
                            for (int i = started.Count - 1; i >= 0; i--)
                                try { WriteCode(started[i].Address, started[i].Before); }
                                catch (Exception rollback) { failures.Add(rollback); }
                            throw new AggregateException("The code change failed and was rolled back where possible.", failures);
                        }
                        return;
                    }
                }
                finally
                {
                    status = Native.NtResumeProcess(Handle);
                    if (status != 0) throw new InvalidOperationException("Cannot resume game threads (NTSTATUS " + status.ToString("X8") + ").");
                }
                Thread.Sleep(2);
            }
            throw new InvalidOperationException("A game thread is busy in this hook. Pause the battle and try again.");
        }

        public void Dispose()
        {
            if (Handle != IntPtr.Zero) Native.CloseHandle(Handle);
            Handle = IntPtr.Zero;
            if (Process != null) Process.Dispose();
            Process = null;
        }
    }

    static class Hooks
    {
        internal static readonly byte[] ParryOriginal = Hex("74 10 4C 8B C6");
        internal static readonly byte[] BraveryOriginal = Hex("F3 41 0F 58 4A 70");
        internal static readonly byte[] ItemOriginalA = Hex("C7 84 BE A4 09 00 00 FF FF FF FF");
        internal static readonly byte[] ItemOriginalB = Hex("C7 84 86 A4 09 00 00 FF FF FF FF");
        internal static readonly CodeChange[] ItemPatches = {
            new CodeChange(0x193847, ItemOriginalA, Nops(11)),
            new CodeChange(0x193A1E, ItemOriginalB, Nops(11)),
            // Battle-result stock deduction and the dedicated one-item removal accessor.
            new CodeChange(0x3A6481, Hex("88 02"), Nops(2)),
            new CodeChange(0xAB75FE, Hex("41 88 10"), Nops(3)),
            new CodeChange(0xAB760A, Hex("41 88 10"), Nops(3))
        };

        internal static byte[] Hex(string text)
        {
            string[] parts = text.Split(' ');
            byte[] result = new byte[parts.Length];
            for (int i = 0; i < parts.Length; i++) result[i] = Convert.ToByte(parts[i], 16);
            return result;
        }

        internal static byte[] Jump(long from, long to, int length)
        {
            if (length < 5) throw new ArgumentOutOfRangeException("length");
            byte[] result = new byte[length];
            for (int i = 0; i < result.Length; i++) result[i] = 0x90;
            result[0] = 0xE9;
            Array.Copy(BitConverter.GetBytes(checked((int)(to - from - 5))), 0, result, 1, 4);
            return result;
        }

        internal static byte[] Parry(long code, long resume, long miss)
        {
            var result = new List<byte>(Hex("75 05 45 84 F6 74 08 4C 8B C6"));
            result.AddRange(Jump(code + result.Count, resume, 5));
            result.AddRange(Jump(code + result.Count, miss, 5));
            return result.ToArray();
        }

        internal static byte[] Bravery(long code, long multiplier, long resume)
        {
            var result = new List<byte>(Hex("50 9C 49 8B 42 10 48 85 C0 74 00 83 78 2C 00 75 00 0F 2F CB 76 00"));
            int scale = result.Count;
            result.AddRange(Hex("F3 0F 59 0D"));
            result.AddRange(BitConverter.GetBytes(checked((int)(multiplier - (code + scale + 8)))));
            int skip = result.Count;
            foreach (int branch in new[] { 9, 15, 20 }) result[branch + 1] = checked((byte)(skip - branch - 2));
            result.AddRange(Hex("9D 58"));
            result.AddRange(BraveryOriginal);
            result.AddRange(Jump(code + result.Count, resume, 5));
            return result.ToArray();
        }

        internal static byte[] Nops(int count)
        {
            byte[] result = new byte[count];
            for (int i = 0; i < count; i++) result[i] = 0x90;
            return result;
        }
    }

    sealed class StatMultiplier
    {
        float baseline, last;
        bool written;
        long address;
        internal float Baseline { get { return baseline; } }

        internal void Update(Game game, long target, int multiplier)
        {
            float value = game.Float(target);
            if (float.IsNaN(value) || float.IsInfinity(value) || value <= 0 || value > 100000000)
                throw new InvalidOperationException("The player stat is invalid; no multiplier was applied.");
            if (target != address) { written = false; address = target; }
            if (!written || value != last) baseline = value;
            float desired = baseline * multiplier;
            if (value != desired)
            {
                game.Float(target, desired);
            }
            last = desired;
            written = multiplier != 1;
        }

        internal void Restore(Game game, long currentTarget)
        {
            if (written && currentTarget == address && game.Float(address) == last) game.Float(address, baseline);
            written = false;
        }
    }

    sealed class Trainer : IDisposable
    {
        internal readonly Game Game = new Game();
        internal readonly StatMultiplier Attack = new StatMultiplier(), Defense = new StatMultiplier();
        internal bool StatsSupported, BraverySupported, ParrySupported, ItemsSupported, VisionSupported;
        internal bool ParryEnabled, ItemsEnabled, BraveryEnabled;
        internal string Compatibility;
        long parryCave, braveryCave;

        internal bool Connect()
        {
            if (!Game.Attach()) return false;
            bool version = Game.Version == "1.0.1.2";
            StatsSupported = version &&
                Game.Matches(0xD8710, Hooks.Hex("48 8B 05 21 DC B3 03 C3")) &&
                Game.Matches(0x112736B, Hooks.Hex("48 85 C0 0F 84 A4 00 00 00 48 8B 88 10 03 00 00"));
            BraverySupported = version && Game.Matches(0x11A5E6,
                Hooks.Hex("F3 41 0F 58 4A 70 F3 41 0F 10 42 6C 0F 2F C8"));
            ParrySupported = version && Game.Matches(0x11F2CE,
                Hooks.Hex("45 84 C9 74 10 4C 8B C6 48 8B D7 48 8B CB E8"));
            ItemsSupported = version &&
                Game.Matches(0x1935E8, Hooks.Hex("48 8B 35 A9 2C A8 03")) &&
                Game.Matches(0x3A63EC, Hooks.Hex("48 8B 05 AD FF 86 03 48 8B 48 68 48 8B 41 08")) &&
                Game.Matches(0x3A6478, Hooks.Hex("84 C9 0F B6 C1 41 0F 44 C7 88 02 41 FF C2")) &&
                Game.Matches(0xAB7572, Hooks.Hex("48 8B 05 27 EE 15 03 48 8B 50 68 48 8B 42 08")) &&
                Game.Matches(0xAB75F2, Hooks.Hex("4D 85 C0 74 16 80 F9 09 72 06 B2 09 41 88 10 C3 84 C9 0F B6 C1 0F 45 D0 41 88 10 C3"));
            foreach (CodeChange patch in Hooks.ItemPatches)
                ItemsSupported = ItemsSupported && Game.Matches(patch.Address, patch.Before);
            VisionSupported = version && Game.Matches(0xA7A3D0,
                Hooks.Hex("48 8B 05 C9 BF 19 03 48 8B 90 F8 00 00 00 48 8B 42 08 48 85 C0 74 1B 48 83 78 08 00 76 14 48 8B 00 48 8B 10"));
            Compatibility = "Stats: " + Availability(StatsSupported) + "; bravery: " + Availability(BraverySupported) +
                "; block-parry: " + Availability(ParrySupported) + "; unlimited items: " + Availability(ItemsSupported) +
                "; Vision points: " + Availability(VisionSupported) + ".";
            return true;
        }

        static string Availability(bool value) { return value ? "ready" : "unsupported/modified"; }

        long CheckedPointer(long address)
        {
            long pointer = Game.Pointer(address);
            if (pointer != 0 && (pointer < 0x10000 || pointer >= 0x800000000000))
                throw new InvalidOperationException("The Vision save-data pointer is invalid.");
            return pointer;
        }

        internal long VisionPointsAddress()
        {
            if (!VisionSupported || !Game.Alive) return 0;
            long root = CheckedPointer(Game.Base + 0x3C163A0);
            if (root == 0) return 0;
            long group = CheckedPointer(root + 0xF8);
            if (group == 0) return 0;
            if (Game.Pointer(group) != Game.Base + 0x33EA8F8)
                throw new InvalidOperationException("The Vision save-data type is incompatible.");
            long list = CheckedPointer(group + 8);
            if (list == 0) return 0;
            long count = Game.Pointer(list + 8);
            if (count == 0) return 0;
            if (count < 0 || count > 1000000)
                throw new InvalidOperationException("The Vision save-data list is invalid.");
            long entries = CheckedPointer(list);
            if (entries == 0) return 0;
            long record = CheckedPointer(entries);
            return record == 0 ? 0 : record + 0x22;
        }

        internal int AddVisionPoints(int amount)
        {
            if (amount < 1 || amount > 999) throw new ArgumentOutOfRangeException("amount", "Choose an amount from 1 to 999.");
            if (!VisionSupported || !Game.Alive) throw new InvalidOperationException("Vision skill points are not available.");
            int status = Native.NtSuspendProcess(Game.Handle);
            if (status != 0) throw new InvalidOperationException("Cannot pause the game to add points (NTSTATUS " + status.ToString("X8") + ").");
            try
            {
                long address = VisionPointsAddress();
                if (address == 0) throw new InvalidOperationException("Load your save before adding Vision skill points.");
                ushort current = BitConverter.ToUInt16(Game.Read(address, 2), 0);
                int total = current + amount;
                if (total > ushort.MaxValue)
                    throw new InvalidOperationException("That addition would exceed the 2-byte point limit. No points were changed.");
                Game.Write(address, BitConverter.GetBytes((ushort)total));
                if (BitConverter.ToUInt16(Game.Read(address, 2), 0) != total)
                    throw new InvalidOperationException("The new Vision point total could not be verified. Check the game before adding again.");
                return total;
            }
            finally
            {
                status = Native.NtResumeProcess(Game.Handle);
                if (status != 0) throw new InvalidOperationException("Cannot resume the game (NTSTATUS " + status.ToString("X8") + ").");
            }
        }

        internal long PlayerStats()
        {
            if (!StatsSupported || !Game.Alive) return 0;
            long pointer = Game.Base + 0x3C16338;
            foreach (int offset in new[] { 0, 8, 0, 0x20, 0x45B8, 0x310 })
            {
                pointer = Game.Pointer(pointer + offset);
                if (pointer == 0) return 0;
                if (pointer < 0x10000 || pointer >= 0x800000000000)
                    throw new InvalidOperationException("The player pointer is invalid.");
            }
            long owner = Game.Pointer(pointer + 0x10);
            if (owner == 0 || Game.Int32(owner + 0x2C) != 0) return 0;
            float maximum = Game.Float(pointer + 0x34), health = Game.Float(pointer + 0x38);
            if (!(maximum > 0 && maximum < 100000000 && health >= 0 && health <= maximum))
                throw new InvalidOperationException("The player health data is invalid.");
            return pointer;
        }

        internal void UpdateStats(int attack, int defense)
        {
            if (attack < 1 || attack > 10 || defense < 1 || defense > 10) throw new ArgumentOutOfRangeException("multiplier");
            long stats = PlayerStats();
            if (stats == 0) return;
            Attack.Update(Game, stats + 0x118, attack);
            Defense.Update(Game, stats + 0x11C, defense);
        }

        internal void SetParry(bool enabled)
        {
            if (!ParrySupported) throw new InvalidOperationException("The block-parry code is not compatible.");
            if (enabled == ParryEnabled) return;
            long site = Game.Base + 0x11F2D1;
            if (enabled && parryCave == 0)
            {
                parryCave = Game.AllocateNear();
                Game.Write(parryCave, Hooks.Parry(parryCave, site + 5, site + 0x12));
                if (!Native.FlushInstructionCache(Game.Handle, (IntPtr)parryCave, (UIntPtr)20))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot flush the parry cave.");
            }
            byte[] jump = Hooks.Jump(site, parryCave, 5);
            Game.ChangeCode(new[] { new CodeChange(site,
                enabled ? Hooks.ParryOriginal : jump, enabled ? jump : Hooks.ParryOriginal) }, parryCave);
            ParryEnabled = enabled;
        }

        internal void SetBravery(int multiplier)
        {
            if (multiplier < 1 || multiplier > 10) throw new ArgumentOutOfRangeException("multiplier");
            if (!BraverySupported) throw new InvalidOperationException("The bravery-gain code is not compatible.");
            bool enabled = multiplier != 1;
            if (!enabled && !BraveryEnabled) return;
            long site = Game.Base + 0x11A5E6;
            if (enabled && braveryCave == 0)
            {
                braveryCave = Game.AllocateNear();
                byte[] code = Hooks.Bravery(braveryCave + 0x40, braveryCave, site + 6);
                Game.Write(braveryCave + 0x40, code);
                if (!Native.FlushInstructionCache(Game.Handle, (IntPtr)(braveryCave + 0x40), (UIntPtr)code.Length))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot flush the bravery cave.");
            }
            if (enabled) Game.Float(braveryCave, multiplier);
            if (enabled == BraveryEnabled) return;
            byte[] jump = Hooks.Jump(site, braveryCave + 0x40, 6);
            Game.ChangeCode(new[] { new CodeChange(site,
                enabled ? Hooks.BraveryOriginal : jump, enabled ? jump : Hooks.BraveryOriginal) }, braveryCave);
            BraveryEnabled = enabled;
        }

        internal void SetItems(bool enabled)
        {
            if (!ItemsSupported) throw new InvalidOperationException("The consumable stock/reuse code is not compatible.");
            if (enabled == ItemsEnabled) return;
            var changes = new List<CodeChange>();
            foreach (CodeChange patch in Hooks.ItemPatches)
                changes.Add(new CodeChange(Game.Base + patch.Address,
                    enabled ? patch.Before : patch.After, enabled ? patch.After : patch.Before));
            Game.ChangeCode(changes, 0);
            ItemsEnabled = enabled;
        }

        public void Dispose()
        {
            if (Game.Alive)
            {
                var errors = new List<Exception>();
                try { if (ParryEnabled) SetParry(false); } catch (Exception ex) { errors.Add(ex); }
                try { if (BraveryEnabled) SetBravery(1); } catch (Exception ex) { errors.Add(ex); }
                try { if (ItemsEnabled) SetItems(false); } catch (Exception ex) { errors.Add(ex); }
                try
                {
                    long stats = PlayerStats();
                    if (stats != 0) { Attack.Restore(Game, stats + 0x118); Defense.Restore(Game, stats + 0x11C); }
                }
                catch (Exception ex) { errors.Add(ex); }
                if (errors.Count != 0) throw new AggregateException("Some changes could not be restored. Restart the game before closing dwoct.", errors);
                if (parryCave != 0) { Game.Free(parryCave); parryCave = 0; }
                if (braveryCave != 0) { Game.Free(braveryCave); braveryCave = 0; }
            }
            Game.Dispose();
        }
    }
}
