"""Small ROS helpers shared by the command-line tools."""

import rclpy


def call(node, srv_type, name, request, timeout_s=30.0):
    """Call a ROS service and wait for the answer. Raises if it is missing or slow."""
    client = node.create_client(srv_type, name)
    if not client.wait_for_service(timeout_sec=5.0):
        raise RuntimeError(f'{name} is not available. Is the node that provides it running?')
    future = client.call_async(request)
    rclpy.spin_until_future_complete(node, future, timeout_sec=timeout_s)
    if future.result() is None:
        raise RuntimeError(f'{name} did not answer within {timeout_s}s')
    return future.result()
