"""Run a whole experiment: many SLAM runs in parallel, each scored when it finishes.

    python run_matrix.py scenarios        # every simulated scenario, 3 runs each
    python run_matrix.py config           # compare mapping.yaml against alternatives
    python run_matrix.py speed            # does replaying at 4x change the results?
    python run_matrix.py datasets         # Freiburg benchmark, for comparison with the literature
    python run_matrix.py datasets_robot_config   # the same datasets with our robot's settings
    python run_matrix.py config_matching  # wider scan-matching window on odometry-stressing scenarios
    python run_matrix.py final            # every scenario with the final mapping.yaml (the headline results)

Results land in ~/hotelslam_runs/results/<experiment>/<run>/metrics.json.
Runs that already have metrics.json are skipped, so an interrupted experiment
can simply be started again. Parallel runs are isolated with ROS_DOMAIN_ID.
"""

import argparse
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from simulator.scenarios import SCENARIOS

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.expanduser('~/hotelslam_runs')
BAGS, DATASETS = os.path.join(RUNS, 'bags'), os.path.join(RUNS, 'datasets')

# Config variants for the `config` experiment: overrides on top of mapping.yaml.
CONFIGS = {
    'ours': {},
    'slam_toolbox_defaults': {'minimum_travel_distance': 0.5, 'minimum_travel_heading': 0.5},
    'wider_loop_search': {'loop_search_maximum_distance': 6.0},
    'wider_matching': {'correlation_search_space_dimension': 1.0},
}
# For the literature comparison every scan becomes a graph node, as in the published results.
EVERY_SCAN = {'minimum_travel_distance': 0.0, 'minimum_travel_heading': 0.0, 'max_laser_range': 25.0}
REPEATS = 3

# Each experiment gets its own block of ROS_DOMAIN_IDs, so experiments running
# at the same time never hear each other's topics.
DOMAIN_BLOCKS = {'datasets': (1, 10), 'config': (10, 40), 'scenarios': (40, 80), 'speed': (80, 100),
                 'datasets_robot_config': (110, 130), 'config_matching': (130, 160), 'final': (160, 200)}


def sim_job(name, scenario, rate=4.0, params=None):
    return {'name': name, 'bag': os.path.join(BAGS, scenario), 'rate': rate, 'params': params or {},
            'evaluate': ['evaluate_sim.py', os.path.join(BAGS, scenario)]}


def experiment(name):
    if name == 'scenarios':
        return [sim_job(f'{s}_run{r}', s) for s in SCENARIOS if s != 'delivery_run' for r in range(REPEATS)]
    if name == 'config':
        return [sim_job(f'{c}_{s}_run{r}', s, params=p) for c, p in CONFIGS.items()
                for s in ('baseline', 'baseline_seed1', 'worst_case') for r in range(2)]
    if name == 'speed':
        return [sim_job(f'baseline_rate{rate:g}_run{r}', 'baseline', rate=rate)
                for rate in (1.0, 4.0) for r in range(2)]
    if name == 'datasets':
        return [{'name': d, 'bag': os.path.join(BAGS, d), 'rate': 1.0, 'params': EVERY_SCAN,
                 'evaluate': ['evaluate_dataset.py', os.path.join(BAGS, d), os.path.join(DATASETS, f'{d}.relations')]}
                for d in ('intel', 'aces', 'mit-csail', 'fr079')]
    if name == 'final':  # every scenario with mapping.yaml exactly as shipped
        return [sim_job(f'{s}_run{r}', s) for s in SCENARIOS if s != 'delivery_run' for r in range(2)]
    if name == 'datasets_robot_config':  # the datasets with our robot's own settings (and the wider-matching variant)
        return [{'name': f'{c}_{d}', 'bag': os.path.join(BAGS, d), 'rate': 1.0,
                 'params': {'max_laser_range': 25.0, **CONFIGS[c]},
                 'evaluate': ['evaluate_dataset.py', os.path.join(BAGS, d), os.path.join(DATASETS, f'{d}.relations')]}
                for d in ('intel', 'fr079', 'aces', 'mit-csail') for c in ('ours', 'wider_matching')]
    if name == 'config_matching':  # the wider-matching variant on the simulated scenarios that stress odometry
        return [sim_job(f'wider_matching_{s}_run{r}', s, params=CONFIGS['wider_matching'])
                for s in ('baseline', 'worst_case', 'bad_odometry', 'wheel_slip') for r in range(3)]
    raise SystemExit(f'unknown experiment {name}')


def run_job(job, out_root, domain):
    out = os.path.join(out_root, job['name'])
    if os.path.exists(os.path.join(out, 'metrics.json')):
        return f"{job['name']}: already done"
    env = dict(os.environ, ROS_DOMAIN_ID=str(domain))
    cmd = [sys.executable, 'run_slam.py', job['bag'], '--out', out, '--rate', str(job['rate'])]
    for k, v in job['params'].items():
        cmd += ['--param', f'{k}={v}']
    slam = subprocess.run(cmd, cwd=HERE, env=env, capture_output=True, text=True)
    if slam.returncode != 0:
        return f"{job['name']}: run_slam FAILED\n{slam.stderr[-800:]}"
    script, *args = job['evaluate']
    score = subprocess.run([sys.executable, script, *args, out], cwd=HERE, env=env, capture_output=True, text=True)
    return f"{job['name']}: {'ok' if score.returncode == 0 else 'evaluate FAILED ' + score.stderr[-500:]}"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('experiment')
    parser.add_argument('--parallel', type=int, default=4)
    args = parser.parse_args()
    jobs = experiment(args.experiment)
    out_root = os.path.join(RUNS, 'results', args.experiment)
    os.makedirs(out_root, exist_ok=True)
    print(f'{args.experiment}: {len(jobs)} runs, {args.parallel} at a time', flush=True)
    first, end = DOMAIN_BLOCKS[args.experiment]
    domains = [first + i % (end - first) for i in range(len(jobs))]  # unique among jobs running together
    with ThreadPoolExecutor(args.parallel) as pool:
        for message in pool.map(lambda jd: run_job(jd[0], out_root, jd[1]), zip(jobs, domains)):
            print(message, flush=True)


if __name__ == '__main__':
    main()
