# Experiment: does the clone drive like you?

Stand-in players: three scripted keyboard personas (not people). 8 seeds × 8 test routes on streets never seen in training. Net 16-24-24-2 (1058 weights), 60 epochs, mirror augmentation.

| Persona | Teacher finishes | Clone finishes | Teacher speed | Clone speed | Teacher hard crashes/route | Clone hard crashes/route |
|---|---|---|---|---|---|---|
| Careful | 100% | 100% | 114 | 115 | 0.00 | 0.00 |
| Hothead | 55% | 64% | 164 | 169 | 0.44 | 0.89 |
| Sloppy | 81% | 63% | 144 | 130 | 0.03 | 0.00 |

Hand-tuned waypoint follower (baseline) finishes 100% of the same routes, and drives the same way whoever is playing.

Mirror check (the in-game style-match %): the clone's own teacher scores highest in 21/24 cases; mean 87% for the own teacher vs 69% for the other two.
Unfinished routes (stuck = stopped for 3 s, timeout = still driving at 40 s), teacher / clone: Careful 0+0 / 0+0, Hothead 29+0 / 23+0, Sloppy 12+0 / 24+0 (of 64).
Style identification: each clone's (speed, crash rate, steering changes) is closest to its own teacher in 19/24 cases (79%; chance 33%).

DAgger ("grab the wheel"): reckless Hothead crews, then 399 correction frames (20 s) from a careful driver → finish rate 64% → 92%, hard crashes/route 0.89 → 0.05, speed 169 → 131. 13.0 hand-backs, each retraining 8 passes (mean 91 ms). Per seed, finish rate after: 100% 75% 100% 100% 88% 75% 100% 100%.

Ablation, same corrections without habit replacement: finish rate 83%, hard crashes/route 0.28, speed 133.

Training 60 epochs on a 30-second lap: median 376 ms, max 422 ms (node v24.18.0, one thread).
