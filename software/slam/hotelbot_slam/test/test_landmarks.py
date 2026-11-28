import json

import pytest

from hotelbot_slam.web.landmarks import Landmarks


def add(store, name, x=1.0, y=2.0, theta=0.5):
    return store.edit(json.dumps({'op': 'add', 'name': name, 'x': x, 'y': y, 'theta': theta}))


def test_add_saves_and_reloads(tmp_path):
    path = tmp_path / 'floor_1' / 'landmarks.json'
    store = Landmarks(str(path))
    assert 'saved Whiteboard' in add(store, 'Whiteboard', 1.23456, -2.0, 0.1)
    assert json.loads(store.json()) == {'landmarks': [
        {'id': 'whiteboard', 'name': 'Whiteboard', 'x': 1.235, 'y': -2.0, 'theta': 0.1}]}
    assert Landmarks(str(path)).items == store.items  # survives a restart


def test_same_name_moves_the_landmark():
    store = Landmarks('')
    add(store, 'Front desk', 1, 1)
    add(store, 'front desk', 5, 6)
    assert [(i['id'], i['x'], i['y']) for i in store.items] == [('front_desk', 5, 6)]


def test_remove(tmp_path):
    store = Landmarks(str(tmp_path / 'l.json'))
    add(store, 'Door')
    store.edit(json.dumps({'op': 'remove', 'id': 'door'}))
    assert store.items == []
    with pytest.raises(ValueError):
        store.edit(json.dumps({'op': 'remove', 'id': 'door'}))


@pytest.mark.parametrize('message', [
    'not json', '[]', '{"op": "fly"}',
    '{"op": "add", "name": "  ", "x": 0, "y": 0}',
    '{"op": "add", "name": "A", "x": "1", "y": 0}',
    '{"op": "add", "name": "A", "x": true, "y": 0}',
])
def test_bad_edits_are_refused(message):
    store = Landmarks('')
    with pytest.raises(ValueError):
        store.edit(message)
    assert store.items == []


def test_unreadable_file_starts_empty(tmp_path):
    path = tmp_path / 'landmarks.json'
    path.write_text('{oops')
    store = Landmarks(str(path))
    assert store.items == [] and 'could not read' in store.problem


def test_launch_keeps_landmarks_next_to_the_map(tmp_path):
    import importlib.util
    from pathlib import Path
    spec = importlib.util.spec_from_file_location(
        'robot_launch', Path(__file__).resolve().parents[1] / 'launch' / 'robot.launch.py')
    launch = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(launch)
    except ImportError:
        pytest.skip('needs ROS 2 launch')
    home = str(Path('~/hotelbot_maps').expanduser())
    assert launch.landmarks_file('', 'mapping', '') == f'{home}/floor_1/landmarks.json'.replace('/', __import__('os').sep) \
        or launch.landmarks_file('', 'mapping', '').endswith('landmarks.json')
    assert launch.landmarks_file('', 'navigate', '/m/floor_2/map.yaml').replace('\\', '/') == '/m/floor_2/landmarks.json'
    assert launch.landmarks_file('', 'navigate', '/repo/eng_lg.yaml').endswith('eng_lg_landmarks.json')
    assert launch.landmarks_file('/x/l.json', 'mapping', '') == '/x/l.json'
