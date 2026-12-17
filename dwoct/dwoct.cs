using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;

namespace Dwoct
{
    sealed class TrainerForm : Form
    {
        Trainer trainer = new Trainer();
        readonly Label status, values, error;
        readonly TrackBar bravery, attack, defense;
        readonly CheckBox parry, items;
        readonly NumericUpDown visionAmount;
        readonly Button addVision;
        readonly Label visionValue;
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        DateTime nextConnect = DateTime.MinValue;
        bool changing;

        internal TrainerForm()
        {
            Text = "dwoct - build 6";
            ClientSize = new Size(490, 540);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            TopMost = true;
            status = new Label { Left = 12, Top = 12, Width = 466, Height = 62, Text = "Waiting for DWORIGINS.exe..." };
            values = new Label { Left = 12, Top = 78, Width = 466, Height = 30 };
            Controls.Add(status); Controls.Add(values);
            bravery = Slider("Bravery regeneration / gain", 115);
            defense = Slider("Defense", 178);
            attack = Slider("Attack", 241);
            parry = new CheckBox { Left = 12, Top = 305, Width = 466, Text = "Perfect parry while blocking" };
            items = new CheckBox { Left = 12, Top = 335, Width = 466, Text = "Unlimited consumables (stock + repeated battle use)" };
            Controls.Add(parry); Controls.Add(items);
            visionAmount = new NumericUpDown { Left = 12, Top = 374, Width = 75, Minimum = 1, Maximum = 999, Value = 1 };
            addVision = new Button { Left = 98, Top = 369, Width = 205, Height = 32, Text = "Add Vision Skill Points" };
            visionValue = new Label { Left = 12, Top = 408, Width = 466, Height = 22 };
            Controls.Add(visionAmount); Controls.Add(addVision); Controls.Add(visionValue);
            Controls.Add(new Label {
                Left = 12, Top = 440, Width = 466, Height = 43,
                Text = "Enable items before use. Keeps current stock; no free items.\r\nVision points are added once per click and are not reverted on close.\r\nClose normally to restore multipliers and combat patches."
            });
            error = new Label { Left = 12, Top = 490, Width = 466, Height = 43, ForeColor = Color.Firebrick };
            Controls.Add(error);
            parry.CheckedChanged += delegate { Change(delegate { trainer.SetParry(parry.Checked); }); };
            items.CheckedChanged += delegate { Change(delegate { trainer.SetItems(items.Checked); }); };
            bravery.ValueChanged += delegate { Change(delegate { trainer.SetBravery(bravery.Value); }); };
            attack.ValueChanged += delegate { Change(delegate { trainer.UpdateStats(attack.Value, defense.Value); }); };
            defense.ValueChanged += delegate { Change(delegate { trainer.UpdateStats(attack.Value, defense.Value); }); };
            addVision.Click += delegate {
                Change(delegate {
                    int amount = decimal.ToInt32(visionAmount.Value);
                    int total = trainer.AddVisionPoints(amount);
                    visionValue.Text = "Vision skill points: " + total + " (added " + amount + ")";
                });
            };
            Availability(false);
            timer.Interval = 100;
            timer.Tick += Tick;
            timer.Start();
            FormClosing += OnClosing;
        }

        TrackBar Slider(string title, int top)
        {
            var label = new Label { Left = 12, Top = top, Width = 390, Text = title };
            var value = new Label { Left = 422, Top = top, Width = 50, Text = "x1", TextAlign = ContentAlignment.TopRight };
            var slider = new TrackBar { Left = 6, Top = top + 18, Width = 472, Minimum = 1, Maximum = 10, Value = 1 };
            slider.ValueChanged += delegate { value.Text = "x" + slider.Value; };
            Controls.Add(label); Controls.Add(value); Controls.Add(slider);
            return slider;
        }

        void Availability(bool connected)
        {
            attack.Enabled = defense.Enabled = connected && trainer.StatsSupported;
            bravery.Enabled = connected && trainer.BraverySupported;
            parry.Enabled = connected && trainer.ParrySupported;
            items.Enabled = connected && trainer.ItemsSupported;
            visionAmount.Enabled = connected && trainer.VisionSupported;
            addVision.Enabled = connected && trainer.VisionSupported && trainer.VisionPointsAddress() != 0;
            if (!connected) visionValue.Text = "Vision skill points: not connected.";
        }

        void Change(Action action)
        {
            if (changing || !trainer.Game.Alive) return;
            try { action(); error.Text = ""; }
            catch (Exception ex) { Fail(ex); }
        }

        void Fail(Exception ex)
        {
            timer.Stop();
            Availability(false);
            error.Text = ex.GetBaseException().Message;
            MessageBox.Show(this, ex.Message + "\r\n\r\nChanges have been stopped. Close dwoct normally to restore its patches.",
                "dwoct - action failed", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }

        void Tick(object sender, EventArgs args)
        {
            try
            {
                if (!trainer.Game.Alive)
                {
                    Availability(false);
                    values.Text = "";
                    if (DateTime.UtcNow < nextConnect) return;
                    nextConnect = DateTime.UtcNow.AddSeconds(3);
                    trainer.Dispose();
                    trainer = new Trainer();
                    changing = true;
                    try
                    {
                        bravery.Value = defense.Value = attack.Value = 1;
                        parry.Checked = items.Checked = false;
                    }
                    finally { changing = false; }
                    if (!trainer.Connect())
                    {
                        status.Text = "Waiting for DWORIGINS.exe...";
                        return;
                    }
                    error.Text = "";
                    status.Text = "Connected to DWORIGINS.exe (PID " + trainer.Game.Process.Id +
                        ", version " + trainer.Game.Version + ").\r\n" + trainer.Compatibility;
                    Availability(true);
                }
                long vision = trainer.VisionPointsAddress();
                addVision.Enabled = trainer.VisionSupported && vision != 0;
                if (vision != 0)
                    visionValue.Text = "Vision skill points: " + BitConverter.ToUInt16(trainer.Game.Read(vision, 2), 0);
                else
                    visionValue.Text = trainer.VisionSupported ? "Load a save to add Vision skill points." : "Vision skill-point code is unsupported or modified.";
                long stats = trainer.PlayerStats();
                if (stats == 0)
                {
                    values.Text = trainer.StatsSupported ? "Waiting for the player to enter a battle." : "Player-stat code is unsupported or modified.";
                    return;
                }
                trainer.UpdateStats(attack.Value, defense.Value);
                values.Text = "Attack: " + trainer.Attack.Baseline.ToString("0.##") + " x" + attack.Value +
                    "    Defense: " + trainer.Defense.Baseline.ToString("0.##") + " x" + defense.Value;
            }
            catch (Exception ex) { Fail(ex); }
        }

        void OnClosing(object sender, FormClosingEventArgs args)
        {
            timer.Stop();
            try { trainer.Dispose(); }
            catch (Exception ex)
            {
                args.Cancel = true;
                error.Text = ex.GetBaseException().Message;
                MessageBox.Show(this, ex.Message, "dwoct - restore failed", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }

        [STAThread]
        static void Main()
        {
            bool created;
            using (var instance = new Mutex(true, "Local\\dwoct-trainer-instance", out created))
            {
                if (!created)
                {
                    MessageBox.Show("dwoct is already running. Use its existing window.", "dwoct");
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new TrainerForm());
            }
        }
    }
}
