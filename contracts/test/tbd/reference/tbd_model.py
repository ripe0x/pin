"""TBD reference model. Integer wei, no shared code with the contract.

Mirrors the ledger rules of contracts/src/tbd/TBD.sol as locked in
issue #448: early mint, minimum, linear stream, exit, remint, a guaranteed
exit window after which the artist can mark the work complete and end the
stream, public sale with a price the artist can move, a fee on every
primary sale, exited spots returning to the pool, and the draft ERC-8060
burn that pays exactly the copy's value. Who receives a minted copy is not
modelled: it changes no ledger value. Time is passed in explicitly as
seconds.

`gen_fixtures.py` prints the values TBDFixtures.t.sol asserts. The
invariant handler in ../invariants keeps its own port of this ledger.
"""
ETH=10**18; DAY=86400
class TBD:
    def __init__(s,P,adv_bps,fee_bps,D,E,N,M,minPP,G,A=0):
        s.P=P; s.fee_bps=fee_bps; s.pfee=0; s.fee=P*fee_bps//10000; s.adv=P*adv_bps//10000; s.L=P-s.adv-s.fee
        s.D=D; s.E=E; s.N=N; s.M=M; s.minPP=minPP; s.G=G; s.A=A
        s.held=0; s.artist=0; s.feeOut=0; s.holdersOut=0; s.early_in=0; s.public_in=0; s.public_bal=0
        s.next_id=1; s.early=set(); s.public=set(); s.early_minted=0; s.early_burned=0; s.reminted=0; s.public_sold=0
        s.t0=None; s.end=None; s.failed=False; s.completed=None; s.pp=None
    def live(s): return len(s.early)+len(s.public)
    def mint(s,n):
        assert s.t0 is None and not s.failed and (s.E==0 or s.early_minted+n<=s.E)
        for _ in range(n): s.early.add(s.next_id); s.next_id+=1
        s.early_minted+=n; s.held+=s.P*n; s.early_in+=s.P*n
    def finalize(s,t):
        if s.early_minted<s.M: s.failed=True; return
        if s.E==0: s.N=s.early_minted+s.A
        f=s.fee*s.early_minted; s.held-=f; s.feeOut+=f; s.t0=t; s.end=t+s.D
    def refund(s,i):
        assert s.failed and i in s.early; s.early.remove(i); s.held-=s.P; s.holdersOut+=s.P
    def value_of(s,t):
        if s.failed: return s.P
        if s.t0 is None or t>=s.end: return 0
        return s.L-(s.L*(t-s.t0))//s.D
    def claimable(s,t):
        if s.t0 is None: return 0
        return s.held-s.value_of(t)*len(s.early)+s.public_bal
    def claim(s,t):
        c=s.claimable(t); assert c>=0
        s.held-=c-s.public_bal; s.public_bal=0; s.artist+=c; return c
    def exit(s,i,t):
        assert s.t0 is not None and i in s.early
        r=s.value_of(t); assert r>0
        s.early.remove(i); s.held-=r; s.holdersOut+=r
        if s.pp is None: s.early_burned+=1
        return r
    def open_spots(s): return s.early_burned-s.reminted
    def can_remint(s,t): return s.t0 is not None and t<s.end and s.pp is None and s.open_spots()>0
    def remint(s,t):
        assert s.can_remint(t)
        s.reminted+=1; s.early.add(s.next_id); s.next_id+=1
        s.held+=s.P-s.fee; s.feeOut+=s.fee; s.early_in+=s.P
        return s.next_id-1
    def complete(s,t):
        assert s.t0 is not None and s.completed is None and t>=s.t0+s.G
        s.completed=t; s.end=min(s.end,t)
    def open_public(s,price):
        assert s.t0 is not None and s.pp is None and price>=s.minPP; s.pp=price; s.pfee=price*s.fee_bps//10000
    def set_public_price(s,price):
        assert s.pp is not None and price>=s.minPP; s.pp=price; s.pfee=price*s.fee_bps//10000
    def burn(s,i,t):
        assert s.failed or s.t0 is not None
        if s.failed: s.refund(i); return s.P
        if i in s.public: s.public.remove(i); return 0
        if s.value_of(t)>0: return s.exit(i,t)
        s.early.remove(i); return 0
    def public_capacity(s): return s.N-s.live()
    def public_mint(s,n):
        assert s.pp is not None and s.live()+n<=s.N
        for _ in range(n): s.public.add(s.next_id); s.next_id+=1
        s.public_sold+=n; s.public_bal+=(s.pp-s.pfee)*n; s.feeOut+=s.pfee*n; s.public_in+=s.pp*n
