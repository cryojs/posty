import numpy as np
import yaml
from nav_msgs.msg import OccupancyGrid

from hotelbot_slam.mapping.save_floor_map import FREE, UNKNOWN, WALL, grid_to_image, write_map


def grid(rows):
    msg = OccupancyGrid()
    msg.info.height, msg.info.width, msg.info.resolution = len(rows), len(rows[0]), 0.05
    msg.info.origin.position.x, msg.info.origin.position.y = -1.0, 2.0
    msg.info.origin.orientation.w = 1.0
    msg.data = [v for row in rows for v in row]
    return msg


def test_cells_become_wall_free_or_unknown_and_the_image_is_flipped():
    # OccupancyGrid row 0 is the bottom of the map; image row 0 is the top.
    image = grid_to_image(grid([[100, 0], [-1, 50]]))
    assert image.tolist() == [[UNKNOWN, UNKNOWN], [WALL, FREE]]


def test_write_map_produces_a_loadable_pgm_and_yaml(tmp_path):
    base = str(tmp_path / 'map')
    write_map(grid([[100, 0, -1]]), base)
    meta = yaml.safe_load(open(base + '.yaml'))
    assert meta['image'] == 'map.pgm' and meta['resolution'] == 0.05
    assert np.allclose(meta['origin'], [-1.0, 2.0, 0.0])
    data = open(base + '.pgm', 'rb').read()
    assert data.startswith(b'P5\n3 1\n255\n') and list(data[-3:]) == [WALL, FREE, UNKNOWN]
