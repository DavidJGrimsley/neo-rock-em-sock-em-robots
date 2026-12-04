"""Author derived Combat packs and bake fitted, posed collision boxes.

Run with the bundled numpy Python. --package copies the inspected staged packs.
Box groups follow dominant skin joints; every fitted vertex is enclosed. Runtime
uses the same 12 cm scale, +Z forward, and host-owned facing/lift as the renderer.
"""
import argparse, copy, hashlib, json, struct, shutil
from collections import Counter
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets/arena'
SCALE = .12 / 1.59857170559
DTYPES = {5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}
WIDTHS = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
GUARDS = (
    'BlockEnter', 'BlockHold', 'BlockExit', 'BlockHit', 'BlockAdvance',
    'BlockStrafeLeft', 'BlockStrafeRight',
)
QUEST_ATTACKS = tuple(f'Combo_{kind}{hand}_Q' for kind in ('Punch', 'Uppercut') for hand in 'LR')
QUEST_WORLD_SCALE = 16
QUEST_MIN_SEPARATION = .090
QUEST_EYE_FORWARD_MODEL = .2028

def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def parse(path):
    b=path.read_bytes(); n=struct.unpack_from('<I',b,12)[0]
    size=struct.unpack_from('<I',b,20+n)[0]
    return json.loads(b[20:20+n]), b[28+n:28+n+size]
def accessor(d,b,index):
    a=d['accessors'][index];v=d['bufferViews'][a['bufferView']]
    dtype=np.dtype(DTYPES[a['componentType']]);w=WIDTHS[a['type']]
    result=np.ndarray((a['count'],w),dtype=dtype,buffer=b,offset=v.get('byteOffset',0)+a.get('byteOffset',0),strides=(v.get('byteStride',dtype.itemsize*w),dtype.itemsize)).astype(float)
    if a.get('normalized'): result/=np.iinfo(dtype).max
    return result
def slerp(a,b,t):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);dot=np.dot(a,b)
    if dot<0:b=-b;dot=-dot
    if dot>.9995:q=(1-t)*a+t*b
    else:
        angle=np.arccos(np.clip(dot,-1,1));q=(np.sin((1-t)*angle)*a+np.sin(t*angle)*b)/np.sin(angle)
    return q/np.linalg.norm(q)
def rotation(q):
    x,y,z,w=q/np.linalg.norm(q)
    return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)], [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)], [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def quaternion(m):
    # Largest diagonal branch avoids instability at 180 degrees.
    vals=np.array([1+m[0,0]-m[1,1]-m[2,2],1-m[0,0]+m[1,1]-m[2,2],1-m[0,0]-m[1,1]+m[2,2],1+np.trace(m)])
    i=int(np.argmax(vals));s=2*np.sqrt(max(0,vals[i]));q=np.zeros(4);q[i]=s/4
    if i==3:q[:3]=[m[2,1]-m[1,2],m[0,2]-m[2,0],m[1,0]-m[0,1]];q[:3]/=s
    elif i==0:q[1:]=[m[0,1]+m[1,0],m[0,2]+m[2,0],m[2,1]-m[1,2]];q[1:]/=s
    elif i==1:q[[0,2,3]]=[m[0,1]+m[1,0],m[1,2]+m[2,1],m[0,2]-m[2,0]];q[[0,2,3]]/=s
    else:q[[0,1,3]]=[m[0,2]+m[2,0],m[1,2]+m[2,1],m[1,0]-m[0,1]];q[[0,1,3]]/=s
    return q/np.linalg.norm(q)
def tracks(d,b,animation):
    return {(ch['target']['node'],ch['target']['path']):(accessor(d,b,animation['samplers'][ch['sampler']]['input'])[:,0],accessor(d,b,animation['samplers'][ch['sampler']]['output'])) for ch in animation['channels']}
def sample(ts,ys,t,path):
    hi=min(len(ts)-1,int(np.searchsorted(ts,t,side='right')));lo=max(0,hi-1)
    f=float(np.clip((t-ts[lo])/(ts[hi]-ts[lo]),0,1)) if hi!=lo else 0
    return slerp(ys[lo],ys[hi],f) if path=='rotation' else (1-f)*ys[lo]+f*ys[hi]
def append_fast(d,b):
    doc=copy.deepcopy(d);binary=bytearray(b)
    source=tracks(d,b,next(a for a in d['animations'] if a['name']=='HitFront'))
    idle=tracks(d,b,next(a for a in d['animations'] if a['name']=='IdleAggro'))
    anim={'name':'HitFrontFast','channels':[],'samplers':[]};timeline=np.arange(13,dtype='<f4')/60
    for (node,path),(ts,ys) in source.items():
        values=[]
        for t in timeline:
            pose=sample(ts,ys,float(t)/.2*.57,path)
            blend=float(np.clip((float(t)-.15)/.05,0,1))
            its,iys=idle[node,path];end=sample(its,iys,0,path)
            values.append(slerp(pose,end,blend) if path=='rotation' else (1-blend)*pose+blend*end)
        outputs=np.array(values,dtype='<f4');sampler={'interpolation':'LINEAR'}
        for key,arr,kind in [('input',timeline.reshape(-1,1),'SCALAR'),('output',outputs,{'translation':'VEC3','rotation':'VEC4','scale':'VEC3'}[path])]:
            binary.extend(b'\0'*(-len(binary)%4));offset=len(binary);payload=arr.tobytes();binary.extend(payload)
            view=len(doc['bufferViews']);doc['bufferViews'].append({'buffer':0,'byteOffset':offset,'byteLength':len(payload)})
            a={'bufferView':view,'componentType':5126,'count':len(arr),'type':kind}
            if key=='input':a.update(min=[0],max=[float(timeline[-1])])
            sampler[key]=len(doc['accessors']);doc['accessors'].append(a)
        anim['channels'].append({'sampler':len(anim['samplers']),'target':{'node':node,'path':path}});anim['samplers'].append(sampler)
    doc['animations'].append(anim);doc['buffers'][0]['byteLength']=len(binary)
    jb=json.dumps(doc,separators=(',',':')).encode();jb+=b' '*(-len(jb)%4);binary.extend(b'\0'*(-len(binary)%4))
    result=struct.pack('<III',0x46546c67,2,28+len(jb)+len(binary))+struct.pack('<II',len(jb),0x4e4f534a)+jb+struct.pack('<II',len(binary),0x004e4942)+binary
    assert doc['animations'][:-1]==d['animations'] and binary[:len(b)]==b
    return result

class Baker:
    def __init__(self,d,b):
        self.d=d;self.b=b;self.parents={c:i for i,n in enumerate(d['nodes']) for c in n.get('children',[])}
        self.joints=d['skins'][0]['joints'];self.names=[d['nodes'][i]['name'] for i in self.joints]
        self.ibms=accessor(d,b,d['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
        points=[];weights=[];joints=[]
        for mesh in d['meshes']:
            # LED fallback duplicates the suit vertices.
            if mesh.get('name','').startswith('Mike_Body_LED'):continue
            for p in mesh['primitives']:
                a=p['attributes'];xyz=accessor(d,b,a['POSITION']);points.append(np.column_stack((xyz,np.ones(len(xyz)))))
                weights.append(accessor(d,b,a['WEIGHTS_0']));joints.append(accessor(d,b,a['JOINTS_0']).astype(int))
        self.points=np.concatenate(points);self.weights=np.concatenate(weights);self.vertex_joints=np.concatenate(joints)
        dominant=self.vertex_joints[np.arange(len(self.weights)),self.weights.argmax(axis=1)]
        self.groups={}
        for name in ['pelvis','spine_01','spine_02','spine_03','head_01','upperarm_l','lowerarm_l','hand_l','upperarm_r','lowerarm_r','hand_r','thigh_l','calf_l','foot_l','thigh_r','calf_r','foot_r']:
            self.groups[name]=[]
        for i,j in enumerate(dominant):
            name=self.names[j]
            if j<=39:group='head_01' if j>=6 else name
            elif 43<=j<=54:group='hand_l'
            elif 58<=j<=69:group='hand_r'
            elif name=='ball_l':group='foot_l'
            elif name=='ball_r':group='foot_r'
            elif name.startswith('clavicle'):group='spine_03'
            else:group=name
            if group in self.groups:self.groups[group].append(i)
        self.groups={k:np.array(v) for k,v in self.groups.items() if v}
        self.node_by_name={n['name']:i for i,n in enumerate(d['nodes']) if 'name' in n}
        self.pose({},0)
        for hand in ['l','r']:
            node=self.node_by_name['hand_'+hand]
            origin=self.last_world[node][:3,3]*SCALE
            forearm=self.groups['lowerarm_'+hand]
            # The gauntlet spans a skin-joint boundary. Include only the distal
            # 17.5 mm of the forearm mesh, excluding the elbow/upper arm.
            wrist=forearm[np.linalg.norm(self.last_xyz[forearm]-origin,axis=1)<=.0175]
            self.groups['glove_'+hand]=np.concatenate((self.groups['hand_'+hand],wrist))
            self.node_by_name['glove_'+hand]=node
    def local_pose(self,track,t):
        local=[{k:np.array(n.get(k,v),dtype=float) for k,v in [('translation',[0,0,0]),('rotation',[0,0,0,1]),('scale',[1,1,1])]} for n in self.d['nodes']]
        for (node,path),(ts,ys) in track.items():local[node][path]=sample(ts,ys,t,path)
        return local
    def worlds(self,local):
        world={}
        def matrix(i):
            if i in world:return world[i]
            trs=local[i];m=np.eye(4);m[:3,:3]=rotation(trs['rotation'])@np.diag(trs['scale']);m[:3,3]=trs['translation']
            if i in self.parents:m=matrix(self.parents[i])@m
            world[i]=m;return m
        for i in range(len(local)):
            matrix(i)
        return world
    def skin(self,world,indices=slice(None)):
        bones=np.array([world[i] for i in self.joints])@self.ibms
        return np.einsum('nk,nkij,nj->ni',self.weights[indices],
                         bones[self.vertex_joints[indices]],self.points[indices])[:,:3]
    def pose(self,track,t):
        world=self.worlds(self.local_pose(track,t))
        xyz=self.skin(world)*SCALE
        self.last_xyz=xyz;self.last_world=world
        boxes=[]
        for name,indices in self.groups.items():
            m=world[self.node_by_name[name]];axes=m[:3,:3].copy();axes/=np.linalg.norm(axes,axis=0)
            # Mike's box-shaped head includes the antenna and face. A fighter-local
            # box fits that silhouette without inheriting the diagonal neck axes.
            if name=='head_01':axes=np.eye(3)
            p=xyz[indices]@axes;lo=p.min(axis=0);hi=p.max(axis=0);center=((lo+hi)/2)@axes.T
            boxes.append(np.concatenate((center,(hi-lo)/2,quaternion(axes))).round(7).tolist())
        return boxes
    def bake(self, names=None):
        result={}
        for animation in self.d['animations']:
            if names is not None and animation['name'] not in names:
                continue
            track=tracks(self.d,self.b,animation);duration=max(ts[-1] for ts,_ in track.values())
            times=np.minimum(np.arange(int(np.ceil(duration*60))+1)/60,duration)
            frames=[self.pose(track,float(t)) for t in times]
            result[animation['name']]={'duration':round(float(duration),7),'frames':frames}
            print(animation['name'],len(frames),flush=True)
        return result


def unit(vector):
    return vector / np.linalg.norm(vector)


def aim_bone(orientation, current, desired):
    """Carry the source roll through the shortest rotation between bone directions."""
    a, b = unit(current), unit(desired)
    alignment = np.dot(a, b)
    if alignment < -0.999999:
        basis = np.eye(3)[np.argmin(np.abs(a))]
        turn = np.r_[unit(np.cross(a, basis)), 0.]
    else:
        turn = np.r_[np.cross(a, b), 1 + alignment]
    return rotation(turn) @ orientation


def frame_rotation(matrix):
    return matrix[:3, :3] / np.linalg.norm(matrix[:3, :3], axis=0)


def smoothstep(value):
    t = float(np.clip(value, 0, 1))
    return t * t * (3 - 2 * t)


def arm_nodes(baker, side):
    return [baker.node_by_name[f'{name}_{side}']
            for name in ('clavicle', 'upperarm', 'lowerarm', 'hand')]


def guard_arm_rotations(side, upper_offset, forearm_offset):
    sign = 1 if side == 'l' else -1
    # Mike's elbow hinges in opposite directions around the upper arm's local Y.
    upper_z = -unit(upper_offset)
    upper_y = -sign * unit(np.cross(upper_offset, forearm_offset))
    upper = np.column_stack((np.cross(upper_y, upper_z), upper_y, upper_z))

    # Both hands extend along -Z. The thumb is on +X (left) or -X (right)
    # and the palm faces -Y. Roll the forearm toward the same outward,
    # forward-facing dorsal frame as the hand to keep the cuff aligned.
    forward = unit(forearm_offset)
    lower_z = -forward
    back = np.array([sign, .22, 1.45])
    lower_y = unit(back - np.dot(back, lower_z) * lower_z)
    lower = np.column_stack((np.cross(lower_y, lower_z), lower_y, lower_z))
    toward_cheek = np.array([-sign * .08, .08, 0.])
    wrist = aim_bone(lower, forward, forward + toward_cheek)
    return upper, lower, wrist


def solve_arm(baker, local, world, side, target, wrist_rotation, pole, protraction,
              bend_margin=.035):
    clavicle, upper, lower, hand = arm_nodes(baker, side)
    shoulder, elbow, wrist = (world[i][:3, 3] for i in (upper, lower, hand))
    upper_vector, lower_vector = elbow - shoulder, wrist - elbow
    upper_length, lower_length = np.linalg.norm(upper_vector), np.linalg.norm(lower_vector)
    delta = target - shoulder
    axis = unit(delta)
    distance = np.linalg.norm(delta)
    # Bring the shoulder forward when the target would straighten the elbow.
    shift = max(0., min(protraction, distance - upper_length - lower_length + bend_margin))
    shoulder = shoulder + axis * shift
    clavicle_parent = world[baker.parents[clavicle]][:3, :3]
    local[clavicle]['translation'] += np.linalg.solve(clavicle_parent, axis * shift)
    distance = np.clip(distance - shift, abs(upper_length - lower_length) + .002,
                       upper_length + lower_length - .002)
    along = (upper_length**2 - lower_length**2 + distance**2) / (2 * distance)
    bend = np.sqrt(upper_length**2 - along**2)
    elbow_direction = unit(pole - np.dot(axis, pole) * axis)
    elbow_offset = axis * along + elbow_direction * bend
    forearm_offset = axis * distance - elbow_offset
    upper_frame = frame_rotation(world[upper])
    lower_frame = frame_rotation(world[lower])
    if wrist_rotation is None:
        upper_hint, lower_hint, wrist_rotation = guard_arm_rotations(side, elbow_offset, forearm_offset)
        upper_rotation = aim_bone(upper_hint, upper_hint @ (upper_frame.T @ upper_vector), elbow_offset)
        lower_rotation = aim_bone(lower_hint, lower_hint @ (lower_frame.T @ lower_vector), forearm_offset)
    else:
        upper_rotation = aim_bone(upper_frame, upper_vector, elbow_offset)
        lower_rotation = aim_bone(lower_frame, lower_vector, forearm_offset)
    local[upper]['rotation'] = quaternion(frame_rotation(world[clavicle]).T @ upper_rotation)
    local[lower]['rotation'] = quaternion(upper_rotation.T @ lower_rotation)
    local[hand]['rotation'] = quaternion(lower_rotation.T @ wrist_rotation)


def guard_pose(baker, local, name, time, duration):
    # Start from the rig's clavicle anchor and arm basis on every bake. The
    # clip may already contain a previous IK pass on these four lanes.
    for side in 'lr':
        clavicle, *arm = arm_nodes(baker, side)
        local[clavicle]['translation'] = np.array(baker.d['nodes'][clavicle]['translation'])
        for node in arm:
            local[node]['rotation'] = np.array(baker.d['nodes'][node]['rotation'])
    world = baker.worlds(local)
    head = baker.skin(world, baker.groups['head_01'])
    head_origin = world[baker.node_by_name['head_01']][:3, 3]
    front = head[:, 2].max()
    phase = time / duration
    if name == 'BlockExit':
        phase = 1 - phase
    if name in ('BlockEnter', 'BlockExit'):
        raise_guard = smoothstep(phase)
    else:
        raise_guard = 1.
    # The strike pushes into the guard briefly, then returns to the hold.
    recoil = np.sin(np.pi * phase)**2 if name == 'BlockHit' else 0.
    sway = np.sin(phase * 2 * np.pi) * .003 if name == 'BlockHold' else 0.
    for side, sign in (('l', 1), ('r', -1)):
        _, upper, _, _ = arm_nodes(baker, side)
        shoulder = world[upper][:3, 3]
        ready = shoulder + np.array([sign * .11, -.25, .16])
        # Keep extra room below the jaw for the rear arm in staggered poses.
        rear = smoothstep((front - shoulder[2] - .31) / .15)
        target = np.array([head_origin[0] + sign * (.145 + .025 * rear),
                           head_origin[1] - .035 - .025 * rear + .010 * recoil + sway,
                           front + .090 - .010 * recoil])
        target = ready + raise_guard * (target - ready)
        # Swing around the lower corner of the helmet on the way to the hold.
        target[0] += sign * .16 * np.sin(np.pi * raise_guard)
        pole = np.array([sign * (.40 + .25 * rear), -1., .12])
        solve_arm(baker, local, world, side, target, None, pole, .28,
                  bend_margin=.035 + .120 * raise_guard)


def offset_world_rotation(baker, local, world, bone, adjustment):
    parent = frame_rotation(world[baker.parents[bone]])
    local[bone]['rotation'] = quaternion(parent.T @ adjustment @ frame_rotation(world[bone]))


def attack_pose(baker, local, world, source, time):
    hand_side = source[-1].lower()
    sign = 1 if hand_side == 'l' else -1
    uppercut = 'Uppercut' in source
    if uppercut:
        # Lean into the rising strike from the torso, keeping the pelvis and feet planted.
        load = smoothstep((time - .24) / .19) * (1 - smoothstep((time - .55) / .20))
        torso = baker.node_by_name['spine_01']
        tilt = np.r_[np.sin(.52 * load), 0., 0., np.cos(.52 * load)]
        offset_world_rotation(baker, local, world, torso, rotation(tilt))
        world = baker.worlds(local)
        reach = smoothstep((time - .29) / .175) * (1 - smoothstep((time - .565) / .18))
        height = np.interp(time, [.29, .40, .48, .547, .60, .68], [.66, .82, .95, 1.07, 1.17, 1.05])
        strike_target = np.array([sign * .076, height, .79])
    else:
        reach = smoothstep((time - .15) / .09) * (1 - smoothstep((time - .38) / .14))
        strike_target = np.array([sign * .11, .70, .738])
    eye = QUEST_MIN_SEPARATION - QUEST_EYE_FORWARD_MODEL * SCALE
    maximum = (.070 if uppercut else min(.068, eye - .12 / QUEST_WORLD_SCALE)) / SCALE
    limit = maximum - .008
    for side, side_sign in (('l', 1), ('r', -1)):
        _, upper, lower, hand = arm_nodes(baker, side)
        wrist_rotation = frame_rotation(world[hand])
        target = world[hand][:3, 3].copy()
        pole = unit(world[lower][:3, 3] - world[upper][:3, 3])
        weight = reach if side == hand_side else 0.
        if weight:
            target = (1 - weight) * target + weight * strike_target
            pole = (1 - weight) * pole + weight * np.array([side_sign * .55, -1., -.12])
            for i in (lower, hand):
                node = baker.d['nodes'][i]
                local[i]['scale'] = (1 - weight) * local[i]['scale'] + weight
                local[i]['translation'] = ((1 - weight) * local[i]['translation']
                                           + weight * np.array(node['translation']))
        # Keep the rendered glove behind the forward limit, including the wrist shell.
        # Measure after IK because source arm scale and mesh skin weights vary during the strike.
        if not weight and baker.skin(world, baker.groups[f'glove_{side}'])[:, 2].max() <= limit:
            continue
        edited = {i: {k: v.copy() for k, v in local[i].items()} for i in arm_nodes(baker, side)}
        for _ in range(6):
            for i, trs in edited.items():
                local[i] = {k: v.copy() for k, v in trs.items()}
            current = baker.worlds(local)
            solve_arm(baker, local, current, side, target, wrist_rotation, pole,
                      (.14 if uppercut else .05) * weight)
            posed = baker.worlds(local)
            excess = baker.skin(posed, baker.groups[f'glove_{side}'])[:, 2].max() - limit
            if excess <= 1e-5:
                break
            target[2] -= excess + .001
        if excess > maximum - limit:
            raise ValueError(f'{source} {side} at {time:.3f}s exceeds the Quest glove reach')


def append_accessor(doc, binary, values):
    array = np.array(values, dtype='<f4')
    count, width = array.shape
    binary.extend(b'\0' * (-len(binary) % 4))
    data = array.tobytes()
    view = {'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data)}
    binary.extend(data)
    entry = {'bufferView': len(doc['bufferViews']), 'componentType': 5126,
             'count': count, 'type': 'SCALAR' if width == 1 else f'VEC{width}'}
    if width == 1:
        entry.update(min=[float(array.min())], max=[float(array.max())])
    doc['bufferViews'].append(view)
    index = len(doc['accessors'])
    doc['accessors'].append(entry)
    return index


def encode_glb(doc, binary):
    doc['buffers'][0]['byteLength'] = len(binary)
    jb = json.dumps(doc, separators=(',', ':')).encode()
    jb += b' ' * (-len(jb) % 4)
    binary.extend(b'\0' * (-len(binary) % 4))
    return (struct.pack('<III', 0x46546c67, 2, 28 + len(jb) + len(binary))
            + struct.pack('<II', len(jb), 0x4e4f534a) + jb
            + struct.pack('<II', len(binary), 0x004e4942) + binary)


def author_guards(baker):
    """Replace only the arm and finger outputs on each guard's existing key times."""
    animations = {a['name']: a for a in baker.d['animations']}
    hold = tracks(baker.d, baker.b, animations['BlockHold'])
    fingers = {key: values[0] for key, (_, values) in hold.items()
               if key[1] == 'rotation'
               and baker.d['nodes'][key[0]]['name'].startswith(('index_', 'pinky_', 'thumb_'))}
    arms = {}
    for side in 'lr':
        clavicle, *arm = arm_nodes(baker, side)
        arms[clavicle, 'translation'] = None
        arms.update({(node, 'rotation'): None for node in arm})

    result = {}
    for name in GUARDS:
        track = tracks(baker.d, baker.b, animations[name])
        duration = max(ts[-1] for ts, _ in track.values())
        timeline = np.unique(np.concatenate([track[key][0] for key in arms]))
        changed = {key: [] for key in arms}
        for time in timeline:
            local = baker.local_pose(track, time)
            guard_pose(baker, local, name, time, duration)
            for (node, prop), values in changed.items():
                value = local[node][prop]
                if prop == 'rotation' and values and np.dot(values[-1], value) < 0:
                    value = -value
                values.append(value)
        outputs = {key: np.array(values)[np.searchsorted(timeline, track[key][0])]
                   for key, values in changed.items()}
        # BlockHold's constant finger tracks also drive the extracted Quest grip.
        # Keep those tracks intact and use their closed pose throughout the guard.
        if name != 'BlockHold':
            outputs.update({key: np.broadcast_to(value, track[key][1].shape)
                            for key, value in fingers.items()})
        result[name] = outputs
    return result


def author_quest_attacks(baker, names):
    """Return shared attack tracks for the Quest clips absent from the source."""
    doc, binary = baker.d, baker.b
    animations = {a['name']: a for a in doc['animations']}
    result = {}
    for name in names:
        source = name.removesuffix('_Q')
        track = tracks(doc, binary, animations[source])
        duration = max(ts[-1] for ts, _ in track.values())
        frame_count = int(np.ceil(duration * 120 - 1e-5))
        timeline = np.linspace(0, duration, frame_count + 1)
        changed = {}
        for side in 'lr':
            clavicle, upper, lower, hand = arm_nodes(baker, side)
            changed.update({(clavicle, 'translation'): [], (upper, 'rotation'): [],
                            (lower, 'rotation'): [], (hand, 'rotation'): []})
            changed.update({(lower, 'scale'): [], (hand, 'scale'): [],
                            (lower, 'translation'): [], (hand, 'translation'): []})
        if 'Uppercut' in name:
            changed[baker.node_by_name['spine_01'], 'rotation'] = []
        for time in timeline:
            local = baker.local_pose(track, time)
            world = baker.worlds(local)
            attack_pose(baker, local, world, source, time)
            for (node, prop), values in changed.items():
                value = local[node][prop].copy()
                if prop == 'rotation' and values and np.dot(values[-1], value) < 0:
                    value = -value
                values.append(value)
        result[name] = (source, timeline, changed)
    return result


def replace_guard_outputs(doc, binary, clips, guards):
    output_uses = Counter(sampler[key] for clip in clips.values()
                          for sampler in clip['samplers'] for key in ('input', 'output'))
    view_uses = Counter(a['bufferView'] for a in doc['accessors'] if 'bufferView' in a)
    for name, outputs in guards.items():
        clip = clips[name]
        for channel in clip['channels']:
            target = channel['target']
            key = (target['node'], target['path'])
            if key not in outputs:
                continue
            index = clip['samplers'][channel['sampler']]['output']
            entry = doc['accessors'][index]
            view = doc['bufferViews'][entry['bufferView']]
            values = outputs[key].astype('<f4')
            assert output_uses[index] == view_uses[entry['bufferView']] == 1
            assert entry['componentType'] == 5126 and 'sparse' not in entry
            assert values.shape == (entry['count'], WIDTHS[entry['type']])
            assert not entry.get('byteOffset') and 'byteStride' not in view
            assert view['byteLength'] == values.nbytes
            start = view.get('byteOffset', 0)
            binary[start:start + values.nbytes] = values.tobytes()


def write_quest_pack(path, destination, guards, attacks):
    doc, original = parse(path)
    binary = bytearray(original)
    clips = {a['name']: a for a in doc['animations']}
    replace_guard_outputs(doc, binary, clips, guards)
    for name, (source, timeline, changed) in attacks.items():
        clip = copy.deepcopy(clips[source])
        clip['name'] = name
        timeline_index = append_accessor(doc, binary, timeline.reshape(-1, 1))
        # Most of the source lanes can still use their original accessors.
        for channel in clip['channels']:
            target = channel['target']
            key = (target['node'], target['path'])
            if key not in changed:
                continue
            clip['samplers'][channel['sampler']].update(
                input=timeline_index, output=append_accessor(doc, binary, changed[key]))
        doc['animations'].append(clip)
    destination.write_bytes(encode_glb(doc, binary))


def sample_digest(doc, binary, animation):
    sha = hashlib.sha256()
    for channel in animation['channels']:
        target = channel['target']
        sampler = animation['samplers'][channel['sampler']]
        sha.update((doc['nodes'][target['node']]['name'] + ':' + target['path']).encode())
        for key in ['input', 'output']:
            sha.update(accessor(doc, binary, sampler[key]).astype('<f4').tobytes())
    return sha.hexdigest()


def write_manifest(path, manifest, newline='\n'):
    path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8', newline=newline)


def bake_quest(source, stage):
    manifest = json.loads((source / 'combat-animation-manifest.json').read_text())
    fighter = json.loads((source / 'fighter-animation-manifest.json').read_text())
    collision = json.loads((source / 'combat-collision-data.json').read_text())
    blue, red = [entry['file'] for entry in manifest['files']]
    source_baker = Baker(*parse(source / blue))
    existing = {a['name'] for a in source_baker.d['animations']}
    missing_attacks = tuple(name for name in QUEST_ATTACKS if name not in existing)
    guards = author_guards(source_baker)
    attacks = author_quest_attacks(source_baker, missing_attacks)
    if missing_attacks:
        manifest['previousPackHashes'] = {file: digest(source / file) for file in (blue, red)}
    for entry in manifest['files']:
        file = entry['file']
        write_quest_pack(source / file, stage / file, guards, attacks)
        entry.update(bytes=(stage / file).stat().st_size, sha256=digest(stage / file))
    doc, binary = parse(stage / blue)
    other_doc, other_binary = parse(stage / red)
    baker = Baker(doc, binary)
    other = Baker(other_doc, other_binary)
    for key in ('points', 'weights', 'vertex_joints', 'ibms'):
        assert np.array_equal(getattr(baker, key), getattr(other, key)), key
    assert list(baker.groups) == list(other.groups) == collision['groups']
    assert len(doc['animations']) == len(other_doc['animations'])
    for animation, other_animation in zip(doc['animations'], other_doc['animations']):
        assert animation['name'] == other_animation['name']
        assert sample_digest(doc, binary, animation) == sample_digest(other_doc, other_binary, other_animation)
    collision['clips'].update(baker.bake(set(guards) | set(attacks)))
    collision['packHashes'] = {entry['file']: entry['sha256'] for entry in manifest['files']}
    by_name = {a['name']: a for a in doc['animations']}
    entries = {entry['name']: entry for entry in manifest['clips']}
    for name in (*guards, *attacks):
        if name not in entries:
            entry = {'name': name, 'durationSeconds': collision['clips'][name]['duration'],
                     'loopRecommended': False, 'file': None}
            manifest['clips'].append(entry)
            entries[name] = entry
        entry = entries[name]
        if name in GUARDS and 'originalSourceSampleSha256' not in entry:
            entry['originalSourceSampleSha256'] = entry['sourceSampleSha256']
        entry['derivation'] = ('Face-forward two-bone guard with tucked elbows and BlockHold fists'
                               if name in GUARDS else f'Quest reach adjustment of {name.removesuffix("_Q")}')
        entry['sourceSampleSha256'] = sample_digest(doc, binary, by_name[name])
    timing_by_clip = {entry['clip']: entry for entry in fighter['combo']}
    quest_combo = fighter.setdefault('questCombo', [])
    existing_timings = {entry['clip'] for entry in quest_combo}
    for name in QUEST_ATTACKS:
        if name in existing_timings:
            continue
        source_clip = name.removesuffix('_Q')
        timing = timing_by_clip[source_clip]
        quest_combo.append({'clip': name, 'baseClip': source_clip, **{
            field: timing[field] for field in ('hand', 'durationSeconds',
                                               'hitCheckSeconds', 'comboCheckSeconds')
        }})
    fighter['combatFiles'] = copy.deepcopy(manifest['files'])
    fighter_path = stage / 'fighter-animation-manifest.json'
    write_manifest(fighter_path, fighter, newline='\r\n')
    fighter_hash = digest(fighter_path)
    manifest['originals'][fighter_path.name] = fighter_hash
    collision['originals'][fighter_path.name] = fighter_hash
    collision_path = stage / 'combat-collision-data.json'
    collision_path.write_bytes((json.dumps(collision, separators=(',', ':')) + '\n').encode())
    manifest['collisionDataSha256'] = digest(collision_path)
    # Keep render evidence tied to the pack it actually covered.
    if 'contactPreviewInspection' in manifest:
        manifest['previousContactPreviewInspection'] = manifest.pop('contactPreviewInspection')
    write_manifest(stage / 'combat-animation-manifest.json', manifest, newline='\r\n')


DAZED = 'HitFrontDazed'
# Two Idle cycles, so the Idle base meets itself at the loop seam.
DAZED_SECONDS = 3.0
DAZED_KEY_RATE = 30
# HitFront's deepest reel is near 0.2 s. A partial weight keeps the stance readable.
DAZED_REEL_PEAK = .22
DAZED_WEIGHT = .6
IDENTITY = np.array([0., 0., 0., 1.])


def dazed_reel(time):
    """HitFront time at a loop time. It eases out and back once and is 0 at both ends."""
    return DAZED_REEL_PEAK * (1 - np.cos(2 * np.pi * time / DAZED_SECONDS)) / 2


def author_dazed(d, b):
    """Return a looping dazed sway: Idle plus a partial HitFront reel.

    The reel is layered on Idle as a local offset from HitFront's first frame. At the
    seam the reel offset is identity with zero velocity and Idle is on a cycle boundary.
    """
    animations = {a['name']: a for a in d['animations']}
    idle = tracks(d, b, animations['Idle'])
    hit = tracks(d, b, animations['HitFront'])
    assert idle.keys() == hit.keys()
    idle_seconds = max(ts[-1] for ts, _ in idle.values())
    cycles = DAZED_SECONDS / idle_seconds
    assert abs(cycles - round(cycles)) < 1e-6, idle_seconds
    timeline = np.arange(int(round(DAZED_SECONDS * DAZED_KEY_RATE)) + 1) / DAZED_KEY_RATE
    outputs = {}
    for key, (hts, hys) in hit.items():
        path = key[1]
        its, iys = idle[key]
        rest = sample(hts, hys, 0, path)
        values = []
        for time in timeline:
            base = sample(its, iys, float(time % idle_seconds), path)
            reel = sample(hts, hys, float(dazed_reel(time)), path)
            if path == 'rotation':
                offset = quaternion(rotation(rest).T @ rotation(reel))
                value = quaternion(rotation(base) @ rotation(slerp(IDENTITY, offset, DAZED_WEIGHT)))
                if values and np.dot(values[-1], value) < 0:
                    value = -value
            elif path == 'scale':
                ratio = np.divide(reel, rest, out=np.ones(3), where=np.abs(rest) > 1e-8)
                value = base * (1 + DAZED_WEIGHT * (ratio - 1))
            else:
                value = base + DAZED_WEIGHT * (reel - rest)
            values.append(value)
        outputs[key] = np.array(values)
    # The final key repeats the first, so a looping player has no seam jump.
    for (node, path), values in outputs.items():
        first = values[0]
        if path == 'rotation' and np.dot(values[-2], first) < 0:
            first = -first
        assert np.allclose(values[-1], first, atol=1e-5), (node, path)
        values[-1] = first
    return timeline, outputs


def write_dazed_pack(path, destination, timeline, outputs):
    """Insert the dazed clip after HitFrontFast. Existing bytes and accessors stay unchanged."""
    doc, original = parse(path)
    binary = bytearray(original)
    assert DAZED not in {a['name'] for a in doc['animations']}
    template = next(a for a in doc['animations'] if a['name'] == 'Idle')
    clip = {'name': DAZED, 'channels': [], 'samplers': []}
    timeline_index = append_accessor(doc, binary, timeline.reshape(-1, 1))
    for channel in template['channels']:
        target = channel['target']
        key = (target['node'], target['path'])
        clip['channels'].append({'sampler': len(clip['samplers']), 'target': dict(target)})
        clip['samplers'].append({'input': timeline_index, 'interpolation': 'LINEAR',
                                 'output': append_accessor(doc, binary, outputs[key])})
    index = next(i for i, a in enumerate(doc['animations']) if a['name'] == 'HitFrontFast') + 1
    doc['animations'].insert(index, clip)
    payload = encode_glb(doc, binary)
    assert bytes(binary[:len(original)]) == original
    destination.write_bytes(payload)


def stage_dazed(source, stage):
    """Stage both Combat packs with the dazed loop, its 60 Hz contact bake and manifests."""
    manifest = json.loads((source / 'combat-animation-manifest.json').read_text(encoding='utf-8'))
    fighter = json.loads((source / 'fighter-animation-manifest.json').read_text(encoding='utf-8'))
    collision = json.loads((source / 'combat-collision-data.json').read_text(encoding='utf-8'))
    blue, red = [entry['file'] for entry in manifest['files']]
    timeline, outputs = author_dazed(*parse(source / blue))
    manifest['previousPackHashes'] = {file: digest(source / file) for file in (blue, red)}
    for entry in manifest['files']:
        file = entry['file']
        write_dazed_pack(source / file, stage / file, timeline, outputs)
        entry.update(bytes=(stage / file).stat().st_size, sha256=digest(stage / file))
    doc, binary = parse(stage / blue)
    other_doc, other_binary = parse(stage / red)
    by_name = {a['name']: a for a in doc['animations']}
    other_by_name = {a['name']: a for a in other_doc['animations']}
    assert (sample_digest(doc, binary, by_name[DAZED])
            == sample_digest(other_doc, other_binary, other_by_name[DAZED]))
    baker = Baker(doc, binary)
    assert list(baker.groups) == collision['groups']
    collision['clips'].update(baker.bake({DAZED}))
    collision['packHashes'] = {entry['file']: entry['sha256'] for entry in manifest['files']}
    index = next(i for i, c in enumerate(manifest['clips']) if c['name'] == 'HitFrontFast') + 1
    manifest['clips'].insert(index, {
        'name': DAZED,
        'durationSeconds': collision['clips'][DAZED]['duration'],
        'loopRecommended': True,
        'derivation': (f'Idle loop with a {DAZED_WEIGHT:g}-weight HitFront reel layered as a '
                       f'local offset from its first frame; the reel eases to '
                       f'{DAZED_REEL_PEAK:g}s and back once per {DAZED_SECONDS:g}s loop'),
        'file': None,
        'sourceSampleSha256': sample_digest(doc, binary, by_name[DAZED]),
    })
    fighter['combatFiles'] = copy.deepcopy(manifest['files'])
    fighter_path = stage / 'fighter-animation-manifest.json'
    write_manifest(fighter_path, fighter, newline='\r\n')
    fighter_hash = digest(fighter_path)
    manifest['originals'][fighter_path.name] = fighter_hash
    collision['originals'][fighter_path.name] = fighter_hash
    collision_path = stage / 'combat-collision-data.json'
    collision_path.write_bytes((json.dumps(collision, separators=(',', ':')) + '\n').encode())
    manifest['collisionDataSha256'] = digest(collision_path)
    write_manifest(stage / 'combat-animation-manifest.json', manifest, newline='\r\n')


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--stage',type=Path,default=ROOT/'.expo/arena-contact');parser.add_argument('--package',action='store_true')
    parser.add_argument('--quest', action='store_true', help='stage the Quest arm animations and collision data')
    parser.add_argument('--dazed', action='store_true', help='stage the looping HitFrontDazed finisher clip')
    parser.add_argument('--source', type=Path, default=ASSETS, help='input packs and manifests for --quest or --dazed')
    args=parser.parse_args()
    stage=args.stage.resolve();stage.mkdir(parents=True,exist_ok=True)
    if args.dazed:
        if stage == args.source.resolve() or args.package:
            parser.error('--dazed requires a separate staging directory')
        stage_dazed(args.source.resolve(), stage)
        return
    if args.quest:
        if stage == args.source.resolve() or args.package:
            parser.error('--quest requires a separate staging directory')
        bake_quest(args.source.resolve(), stage)
        return
    if args.package:
        collision=json.loads((stage/'combat-collision-data.json').read_text())
        manifest=json.loads((stage/'combat-animation-manifest.json').read_text())
        inspection=json.loads((stage/'previews/contact-inspection.json').read_text())
        assert inspection['packHashes']==collision['packHashes'] and inspection['collisionDataSha256']==manifest['collisionDataSha256']
        assert all(digest(ASSETS/n)==h for n,h in collision['originals'].items())
        assert all(digest(ASSETS/n) in [h,collision['packHashes'][n]] for n,h in manifest['previousPackHashes'].items())
        manifest['contactPreviewInspection']=inspection
        (stage/'combat-animation-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
        for name in list(collision['packHashes'])+['combat-animation-manifest.json','combat-collision-data.json']:shutil.copyfile(stage/name,ASSETS/name)
        print('Packaged inspected contact packs');return
    manifest=json.loads((ASSETS/'combat-animation-manifest.json').read_text())
    already_fast=any(c['name']=='HitFrontFast' for c in manifest['clips'])
    protected={name:digest(ASSETS/name) for name in manifest['originals']}
    previous={f['file']:digest(ASSETS/f['file']) for f in manifest['files']}
    for entry in manifest['files']:
        d,b=parse(ASSETS/entry['file']);payload=(ASSETS/entry['file']).read_bytes() if already_fast else append_fast(d,b);(stage/entry['file']).write_bytes(payload)
        entry.update(bytes=len(payload),sha256=digest(stage/entry['file']))
    if not already_fast:manifest['clips'].append({'name':'HitFrontFast','durationSeconds':.2,'loopRecommended':False,'derivation':'HitFront retimed to 200ms; final 50ms blend to IdleAggro start','file':None})
    manifest['previousPackHashes']=previous
    d,b=parse(stage/manifest['files'][0]['file']);baker=Baker(d,b)
    fast = next(a for a in d['animations'] if a['name'] == 'HitFrontFast')
    fast_entry = next(entry for entry in manifest['clips'] if entry['name'] == 'HitFrontFast')
    fast_entry['sourceSampleSha256'] = sample_digest(d, b, fast)
    collision={'schemaVersion':1,'sampleRate':60,'fighterScale':SCALE,'toleranceMeters':.001,'groups':list(baker.groups),'clips':baker.bake(),'packHashes':{f['file']:f['sha256'] for f in manifest['files']},'originals':protected}
    # Colors share identical mesh positions, joint weights, and animation samples.
    rd,rb=parse(stage/manifest['files'][1]['file']);other=Baker(rd,rb)
    assert list(baker.groups)==list(other.groups)
    assert np.array_equal(baker.points,other.points) and np.array_equal(baker.weights,other.weights) and np.array_equal(baker.vertex_joints,other.vertex_joints)
    for a,ra in zip(d['animations'],rd['animations']):
        left=tracks(d,b,a);right=tracks(rd,rb,ra);assert a['name']==ra['name'] and left.keys()==right.keys()
        assert all(np.array_equal(left[k][0],right[k][0]) and np.array_equal(left[k][1],right[k][1]) for k in left)
    collision['bothColorsPoseIdentical']=True
    (stage/'combat-collision-data.json').write_text(json.dumps(collision,separators=(',',':'))+'\n')
    manifest['collisionDataSha256']=digest(stage/'combat-collision-data.json')
    (stage/'combat-animation-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    assert all(digest(ASSETS/n)==h for n,h in protected.items())
    if args.package:
        inspection=json.loads((stage/'previews/contact-inspection.json').read_text())
        assert inspection['packHashes']==collision['packHashes'] and inspection['collisionDataSha256']==manifest['collisionDataSha256']
        manifest['contactPreviewInspection']=inspection
        (stage/'combat-animation-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
        for name in list(previous)+['combat-animation-manifest.json','combat-collision-data.json']:shutil.copyfile(stage/name,ASSETS/name)
    print(json.dumps({'files':manifest['files'],'groups':list(baker.groups),'originalsPreserved':True,'packaged':args.package},indent=2))
if __name__=='__main__':main()
