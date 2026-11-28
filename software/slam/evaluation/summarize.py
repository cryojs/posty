"""Collect every experiment's metrics.json into markdown tables (results/results.md).

    python summarize.py            # tables only
    python summarize.py --plots    # also save one overview picture per scenario in results/plots/
"""

import argparse
import glob
import json
import os
import re
import shutil
from collections import defaultdict

import numpy as np

RESULTS = os.path.expanduser('~/hotelslam_runs/results')
RUNS_BAGS = os.path.expanduser('~/hotelslam_runs/bags')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'results.md')

# Kuemmerle et al. 2009, Tables 1 and 2: mean absolute relation error, translation (m) / rotation (deg).
PUBLISHED = {
    'intel': {'Graph mapping': (0.031, 1.3), 'RBPF (50 particles)': (0.070, 3.0), 'Scan matching': (0.220, 1.7)},
    'aces': {'Graph mapping': (0.044, 0.4), 'RBPF (50 particles)': (0.060, 1.2), 'Scan matching': (0.173, 1.2)},
    'mit-csail': {'Graph mapping': (0.004, 0.05), 'RBPF (50 particles)': (0.049, 0.6), 'Scan matching': (0.106, 1.4)},
    'fr079': {'Graph mapping': (0.056, 0.6), 'RBPF (50 particles)': (0.061, 0.6), 'Scan matching': (0.258, 1.7)},
}


def runs(experiment):
    """{group: [metrics, ...]}, grouping repeated runs (name_runN) together."""
    groups = defaultdict(list)
    for path in sorted(glob.glob(os.path.join(RESULTS, experiment, '*', 'metrics.json'))):
        name = os.path.basename(os.path.dirname(path))
        groups[re.sub(r'_run\d+$', '', name)].append(json.load(open(path)))
    return groups


def get(m, path):
    for key in path.split('.'):
        m = m.get(key, {}) if isinstance(m, dict) else {}
    return m if isinstance(m, (int, float)) else np.nan


def stat(ms, path, fmt='{:.2f}'):
    """'mean (worst)' over repeated runs."""
    values = np.array([get(m, path) for m in ms], dtype=float)
    if np.isnan(values).all():
        return 'n/a'
    worst = np.nanmax(values) if 'precision' not in path and 'recall' not in path else np.nanmin(values)
    return f'{fmt.format(np.nanmean(values))} ({fmt.format(worst)})' if len(values) > 1 else fmt.format(values[0])


def table(header, rows):
    lines = ['| ' + ' | '.join(header) + ' |', '|' + '---|' * len(header)]
    lines += ['| ' + ' | '.join(map(str, r)) + ' |' for r in rows]
    return '\n'.join(lines)


SIM_COLUMNS = [
    ('runs', None), ('path error, aligned (m)', 'online.ate_aligned.rmse_m'),
    ('path error, raw (m)', 'online.ate.rmse_m'), ('final graph error, aligned (m)', 'final.ate_aligned.rmse_m'),
    ('drift per 10 m', 'online.rpe_10m.trans_pct'), ('heading drift per 10 m (deg)', 'online.rpe_10m.rot_mean_deg'),
    ('map precision', 'map.aligned.precision'), ('map recall', 'map.aligned.recall'),
    ('map rotation (deg)', 'map.map_rotation_deg'), ('odometry-only error (m)', 'odometry_only.ate.rmse_m'),
    ('CPU, % of one core', 'cpu.pct_of_one_core_at_real_speed'),
]


def sim_table(groups):
    rows = []
    for name, ms in groups.items():
        cells = []
        for label, path in SIM_COLUMNS:
            if path is None:
                cells.append(len(ms))
            elif 'precision' in path or 'recall' in path:
                cells.append(stat(ms, path, '{:.0%}'))
            elif 'pct' in path and 'cpu' not in path:
                cells.append(stat(ms, path, '{:.2f}%'))
            elif 'cpu' in path:
                cells.append(stat(ms, path, '{:.0f}%'))
            else:
                cells.append(stat(ms, path))
        rows.append([name, *cells])
    return table(['scenario', *[c for c, _ in SIM_COLUMNS]], rows)


def dataset_table(groups):
    rows = []
    for name, ms in groups.items():
        m = ms[0]
        n = get(m, 'node_relations.final.relations')
        for label, key in [('slam_toolbox, final graph', 'node_relations.final'),
                           ('slam_toolbox, online', 'node_relations.online'),
                           ('raw odometry', 'node_relations.odometry_only'),
                           ('slam_toolbox final, all relations (odometry bridges skipped scans)',
                            'all_relations.final')]:
            rows.append([name, label, f"{get(m, key + '.trans_m'):.3f}", f"{get(m, key + '.trans_median_m'):.3f}",
                         f"{get(m, key + '.rot_deg'):.2f}", f"{get(m, key + '.rot_median_deg'):.2f}",
                         int(n) if label.endswith('final graph') and n == n else ''])
        for method, (trans, rot) in PUBLISHED.get(name, {}).items():
            rows.append([name, f'{method} (published)', f'{trans:.3f}', '', f'{rot:.2f}', '', ''])
    return table(['dataset', 'method', 'translation mean (m)', 'translation median (m)', 'rotation mean (deg)',
                  'rotation median (deg)', 'relations'], rows)


def localization_table(groups):
    rows = []
    for name, ms in groups.items():
        m = ms[0]
        settle = m.get('seconds_to_first_below_0.2m')
        rows.append([name, f"{m['start_error']['m']} m / {m['start_error']['deg']} deg",
                     *[f"{m[k]:.2f}" for k in ('mean_m', 'p95_m', 'max_m', 'heading_mean_deg')],
                     f"{m['pct_time_over_0.3m']:.1f}%", 'never' if settle is None else f'{settle:.0f}'])
    return table(['case', 'start error', 'mean error (m)', '95th pct (m)', 'max (m)', 'heading error (deg)',
                  'time > 0.3 m off', 's until < 0.2 m'], rows)


def save_scenario_plots():
    from plots import overview  # imports matplotlib; only needed for --plots
    out_dir = os.path.join(os.path.dirname(OUT), 'plots')
    os.makedirs(out_dir, exist_ok=True)
    for run in sorted(glob.glob(os.path.join(RESULTS, 'final', '*_run0'))):
        scenario = re.sub(r'_run0$', '', os.path.basename(run))
        png = overview(os.path.join(RUNS_BAGS, scenario), run)
        shutil.move(png, os.path.join(out_dir, f'{scenario}.png'))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--plots', action='store_true')
    args = parser.parse_args()
    if args.plots:
        save_scenario_plots()
    sections = ['# SLAM test results', '', 'Generated by `evaluation/summarize.py`. Values are '
                '"mean (worst)" over repeated runs. See evaluation/README.md for what each column means.']
    for title, experiment, make in [('Final configuration: every simulated scenario', 'final', sim_table),
                                    ('Simulated scenarios with the first configuration', 'scenarios', sim_table),
                                    ('Configuration comparison', 'config', sim_table),
                                    ('Wider scan-matching window', 'config_matching', sim_table),
                                    ('Playback speed', 'speed', sim_table),
                                    ('Freiburg benchmark datasets (Kuemmerle et al. 2009)', 'datasets', dataset_table),
                                    ('Freiburg datasets with the robot configuration', 'datasets_robot_config',
                                     dataset_table),
                                    ('Localization with AMCL on a SLAM map', 'localization', localization_table)]:
        groups = runs(experiment)
        if groups:
            sections += ['', f'## {title}', '', make(groups)]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        f.write('\n'.join(sections) + '\n')
    print(open(OUT).read())


if __name__ == '__main__':
    main()
