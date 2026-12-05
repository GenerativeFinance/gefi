"""Distinct-address topology for the public-artifact pilot: one Linux network namespace per role (#79).

    sudo python3 topology.py setup --out topology.json     # bridge + one namespace per role
    sudo python3 topology.py probe --topology topology.json # record the isolation actually present
    sudo python3 topology.py teardown --topology topology.json

Each role gets its own network stack (interfaces, loopback, routes, sockets) and its own /etc/hosts, joined by a
bridge in the initial namespace, which also hosts the grant service address. This is NOT independent hosts: the
kernel, clock, filesystem, process table and user are shared. Requires root and iproute2.
"""
import argparse
import json
from pathlib import Path
import socket
import subprocess
import sys
import time

SUBNET = '10.77.0'
BRIDGE = 'gefi-br0'
DOMAIN = 'gefi.test'
GRANT_SERVICE = {'address': f'{SUBNET}.1', 'hostname': f'grants.{DOMAIN}'}
ROLES = {'coordinator': 10, 'participant-1': 11, 'participant-2': 12, 'participant-3': 13,
         'recipient-1': 21, 'recipient-2': 22, 'recipient-3': 23}


def ip(*args, check=True):
    return subprocess.run(['ip', *args], check=check, capture_output=True, text=True)


def namespace(role):
    return 'gefi-' + role.replace('participant-', 'p').replace('recipient-', 'r').replace('coordinator', 'coord')


def layout():
    roles = {role: {'namespace': namespace(role), 'address': f'{SUBNET}.{host}', 'hostname': f'{role}.{DOMAIN}'}
             for role, host in ROLES.items()}
    return {'kind': 'linux-network-namespaces', 'bridge': BRIDGE, 'subnet': f'{SUBNET}.0/24', 'grantService': GRANT_SERVICE,
            'roles': roles}


def hosts_file(topo):
    lines = ['127.0.0.1 localhost', f"{topo['grantService']['address']} {topo['grantService']['hostname']}"]
    lines += [f"{r['address']} {r['hostname']}" for r in topo['roles'].values()]
    return '\n'.join(lines) + '\n'


def setup(out):
    topo = layout()
    teardown(topo, quiet=True)
    ip('link', 'add', BRIDGE, 'type', 'bridge')
    ip('addr', 'add', f"{GRANT_SERVICE['address']}/24", 'dev', BRIDGE)
    ip('link', 'set', BRIDGE, 'up')
    for index, (role, spec) in enumerate(topo['roles'].items()):
        ns, host_side, ns_side = spec['namespace'], f'gefi-h{index}', f'gefi-n{index}'
        ip('netns', 'add', ns)
        ip('link', 'add', host_side, 'type', 'veth', 'peer', 'name', ns_side)
        ip('link', 'set', host_side, 'master', BRIDGE, 'up')
        ip('link', 'set', ns_side, 'netns', ns)
        ip('-n', ns, 'addr', 'add', f"{spec['address']}/24", 'dev', ns_side)
        ip('-n', ns, 'link', 'set', ns_side, 'up')
        ip('-n', ns, 'link', 'set', 'lo', 'up')
        etc = Path('/etc/netns') / ns
        etc.mkdir(parents=True, exist_ok=True)
        (etc / 'hosts').write_text(hosts_file(topo))  # bind-mounted over /etc/hosts by `ip netns exec`
        spec['interface'] = ns_side
    Path(out).write_text(json.dumps(topo, indent=2) + '\n')
    return topo


def teardown(topo, quiet=False):
    for spec in topo['roles'].values():
        ip('netns', 'del', spec['namespace'], check=False)
        etc = Path('/etc/netns') / spec['namespace']
        if etc.exists():
            for item in etc.iterdir():
                item.unlink()
            etc.rmdir()
    for index in range(len(topo['roles'])):
        ip('link', 'del', f'gefi-h{index}', check=False)  # host side of a pair whose namespace is already gone
    ip('link', 'del', topo.get('bridge', BRIDGE), check=False)


def run_in(ns, code):
    return subprocess.run(['ip', 'netns', 'exec', ns, sys.executable, '-c', code], capture_output=True, text=True, timeout=20)


def probe(topo):
    """Observe, rather than assume, what separates the roles."""
    coord, r1 = topo['roles']['coordinator'], topo['roles']['recipient-1']
    listener = subprocess.Popen(['ip', 'netns', 'exec', coord['namespace'], sys.executable, '-c',
                                 'import socket,sys,time\n'
                                 's=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);'
                                 's.bind(("127.0.0.1",47001));s.listen();'
                                 't=socket.socket();t.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);'
                                 f't.bind(("{coord["address"]}",47002));t.listen();print("up",flush=True);time.sleep(15)'],
                                stdout=subprocess.PIPE, text=True)
    assert listener.stdout.readline().strip() == 'up'
    try:
        reach = run_in(r1['namespace'], 'import socket,json\n'
                       'def c(h,p):\n'
                       ' s=socket.socket();s.settimeout(2)\n'
                       ' try:return s.connect_ex((h,p))\n'
                       ' finally:s.close()\n'
                       f'print(json.dumps({{"coordinatorLoopbackFromRecipient":c("127.0.0.1",47001),'
                       f'"coordinatorAddressFromRecipient":c("{coord["address"]}",47002),'
                       f'"coordinatorHostnameResolves":socket.gethostbyname("{coord["hostname"]}"),'
                       f'"grantServiceHostnameResolves":socket.gethostbyname("{topo["grantService"]["hostname"]}")}}))')
    finally:
        listener.kill()
        listener.wait()
    interfaces = {role: sorted(line.split(':')[0].strip() for line in
                               subprocess.run(['ip', 'netns', 'exec', spec['namespace'], 'cat', '/proc/net/dev'],
                                              capture_output=True, text=True, check=True).stdout.splitlines()[2:])
                  for role, spec in topo['roles'].items()}
    inode = lambda ns: subprocess.run(['ip', 'netns', 'exec', ns, 'readlink', '/proc/self/ns/net'], capture_output=True,
                                      text=True, check=True).stdout.strip()
    shared = lambda kind: subprocess.run(['ip', 'netns', 'exec', coord['namespace'], 'readlink', f'/proc/self/ns/{kind}'],
                                         capture_output=True, text=True).stdout.strip() == \
        subprocess.run(['readlink', f'/proc/self/ns/{kind}'], capture_output=True, text=True).stdout.strip()
    observed = json.loads(reach.stdout)
    return {'kind': topo['kind'], 'hostname': socket.gethostname(), 'observedAt': time.time(),
            'networkNamespaces': {role: inode(spec['namespace']) for role, spec in topo['roles'].items()},
            'interfaces': interfaces, 'reachability': observed,
            'separate': ['network stack (interfaces, loopback, routes, sockets)', 'hosts file'],
            'shared': {'kernel': True, 'clock': True, 'filesystem': True, 'user': True,
                       'pidNamespace': shared('pid'), 'mountNamespaceDiffersOnlyForHostsFile': not shared('mnt')},
            'notIndependentHosts': True}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('setup').add_argument('--out', required=True)
    for name in ('probe', 'teardown'):
        sub.add_parser(name).add_argument('--topology', required=True)
    args = parser.parse_args()
    if args.command == 'setup':
        print(json.dumps(setup(args.out)['roles']['coordinator']))
    elif args.command == 'probe':
        print(json.dumps(probe(json.loads(Path(args.topology).read_text())), indent=2))
    else:
        teardown(json.loads(Path(args.topology).read_text()))


if __name__ == '__main__':
    main()
