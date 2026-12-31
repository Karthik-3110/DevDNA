const sensitivePath=path=>/(^|\/)(\.env(?:\.|$)|\.npmrc|\.netrc|service[-_]?account)|credential|private[_-]?key|secrets?\.(?:json|ya?ml|toml)|\.(?:pem|key|p12)$/i.test(path)
// Filter before chunking and once more at the provider boundary for legacy indexes.
function redact(value){
 return String(value??"")
 .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,"[private key removed]")
 .replace(/\b(?:gh[pousr]_|github_pat_|AIza|sk-|AKIA|ya29\.)[\w.-]{12,}/g,"[redacted]")
 .replace(/\bBearer\s+[\w.+/=-]+/gi,"Bearer [redacted]")
 .replace(/([a-z][a-z\d+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi,"$1[redacted]@")
 .replace(/([\w.-]*(?:secret|api[_-]?key|token|password|passwd|private[_-]?key|database_url|mongo(?:db)?_uri)[\w.-]*["']?\s*[:=]\s*)[^\r\n]+/gi,"$1[redacted]")
}
module.exports={sensitivePath,redact}
