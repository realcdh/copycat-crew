// A tiny multilayer perceptron with Adam, written out by hand so it trains in the browser in ~100 ms
// with no library and no download. Hidden layers use tanh; the output is tanh too (steer, throttle ∈ [-1, 1]).
import { rng } from './rng.js';

export function makeMLP(sizes, seed = 1) {
  const r = rng(seed), layers = [];
  for (let l = 0; l < sizes.length - 1; l++) {
    const nin = sizes[l], nout = sizes[l + 1], scale = Math.sqrt(1 / nin);
    const W = new Float64Array(nin * nout).map(() => r.normal() * scale), b = new Float64Array(nout);
    layers.push({ nin, nout, W, b, mW: new Float64Array(W.length), vW: new Float64Array(W.length), mb: new Float64Array(nout), vb: new Float64Array(nout) });
  }
  return { sizes, layers, t: 0 };
}

export function forward(net, x, keep = null) {
  let a = x;
  for (const L of net.layers) {
    const z = new Float64Array(L.nout);
    for (let o = 0; o < L.nout; o++) {
      let s = L.b[o];
      const row = o * L.nin;
      for (let i = 0; i < L.nin; i++) s += L.W[row + i] * a[i];
      z[o] = Math.tanh(s);
    }
    if (keep) keep.push(a);
    a = z;
  }
  if (keep) keep.push(a);
  return a;
}

// One Adam step on a mini-batch; returns the batch's mean squared error. `weights` lets the output
// dimensions count differently (steering matters more than throttle for staying on the road).
export function trainBatch(net, X, Y, { lr = 0.01, weights = null, b1 = 0.9, b2 = 0.999, eps = 1e-8 } = {}) {
  const gW = net.layers.map((L) => new Float64Array(L.W.length)), gb = net.layers.map((L) => new Float64Array(L.nout));
  let loss = 0;
  for (let n = 0; n < X.length; n++) {
    const acts = [];
    const out = forward(net, X[n], acts);
    let delta = new Float64Array(out.length);
    for (let k = 0; k < out.length; k++) {
      const w = weights ? weights[k] : 1, e = out[k] - Y[n][k];
      loss += w * e * e;
      delta[k] = 2 * w * e * (1 - out[k] * out[k]);
    }
    for (let l = net.layers.length - 1; l >= 0; l--) {
      const L = net.layers[l], a = acts[l];
      const prev = l > 0 ? new Float64Array(L.nin) : null;
      for (let o = 0; o < L.nout; o++) {
        const d = delta[o], row = o * L.nin;
        gb[l][o] += d;
        for (let i = 0; i < L.nin; i++) {
          gW[l][row + i] += d * a[i];
          if (prev) prev[i] += d * L.W[row + i];
        }
      }
      if (prev) for (let i = 0; i < L.nin; i++) prev[i] *= 1 - a[i] * a[i];
      delta = prev;
    }
  }
  net.t++;
  const inv = 1 / X.length, c1 = 1 - Math.pow(b1, net.t), c2 = 1 - Math.pow(b2, net.t);
  net.layers.forEach((L, l) => {
    adam(L.W, gW[l], L.mW, L.vW);
    adam(L.b, gb[l], L.mb, L.vb);
  });
  function adam(p, g, m, v) {
    for (let i = 0; i < p.length; i++) {
      const gi = g[i] * inv;
      m[i] = b1 * m[i] + (1 - b1) * gi;
      v[i] = b2 * v[i] + (1 - b2) * gi * gi;
      p[i] -= (lr * (m[i] / c1)) / (Math.sqrt(v[i] / c2) + eps);
    }
  }
  return loss * inv;
}

export function paramCount(net) {
  return net.layers.reduce((s, L) => s + L.W.length + L.b.length, 0);
}

export function toJSON(net) {
  return { sizes: net.sizes, layers: net.layers.map((L) => ({ W: Array.from(L.W), b: Array.from(L.b) })) };
}

export function fromJSON(obj) {
  const net = makeMLP(obj.sizes, 1);
  obj.layers.forEach((L, i) => { net.layers[i].W.set(L.W); net.layers[i].b.set(L.b); });
  return net;
}
