"""Scan every reachable Git blob, never print matched credential values."""
import subprocess,re,json
patterns={
 'private-key':rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
 'google-api-key':rb'AIza[0-9A-Za-z_-]{35}',
 'github-token':rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})',
 'aws-access-key':rb'(?:AKIA|ASIA)[A-Z0-9]{16}',
 'provider-token':rb'sk-[A-Za-z0-9_-]{24,}',
 'slack-token':rb'xox[baprs]-[0-9A-Za-z-]{20,}',
}
objects=subprocess.check_output(['git','rev-list','--objects','--all']).decode().splitlines()
findings=[];scanned=0
for entry in objects:
 sha,_,path=entry.partition(' ')
 if subprocess.check_output(['git','cat-file','-t',sha]).strip()!=b'blob':continue
 data=subprocess.check_output(['git','cat-file','blob',sha]);scanned+=1
 for label,pattern in patterns.items():
  if re.search(pattern,data):findings.append({'blob':sha,'path':path,'rule':label})
print(json.dumps({'reachableBlobsScanned':scanned,'findings':findings,'scope':'All locally reachable refs; pattern scan, not proof of absence of arbitrary secrets'},indent=2))
raise SystemExit(bool(findings))
