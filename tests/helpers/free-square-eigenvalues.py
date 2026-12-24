"""Gibt die ersten n dimensionslosen Eigenwerte Omega = omega a^2 sqrt(rho h / D) der freien quadratischen Platte
mit dem Solver aus chladnitype (nur importiert, nicht veraendert) als JSON aus. Aufruf: python free-square-eigenvalues.py <chladnitype-Pfad> <nu> <nx> <n>."""
import json, sys
import numpy as np
sys.path.insert(0, sys.argv[1])
from chladni.fem import PlateModel, assemble, solve_modes

nu, nx, n = float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
m = PlateModel(Lx=0.30, Ly=0.30, nu=nu, nx=nx, ny=nx)
r = solve_modes(assemble(m), k=n + 4)
w = 2.0 * np.pi * r.frequencies_hz
omega = w * m.Lx ** 2 * np.sqrt(m.rho * m.h / m.D)
print(json.dumps([float(x) for x in omega[:n]]))
