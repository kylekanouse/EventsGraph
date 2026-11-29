// Trimmed from answers CAIDA AS Rank and RIPEstat gave for AS20965 on 2026-11-29.
export const CAIDA_FIRST = {
  "data": {
    "focus": {
      "asn": "20965",
      "asnName": "GEANT",
      "rank": 93,
      "cone": {
        "numberAsns": 617
      },
      "organization": {
        "orgName": "GEANT Vereniging"
      },
      "country": {
        "iso": "NL"
      }
    },
    "links": {
      "edges": [
        {
          "node": {
            "relationship": "provider",
            "numberPaths": 7053,
            "asn1": {
              "asn": "11537",
              "asnName": "INTERNET2-RESEARCH-EDU",
              "rank": 46,
              "country": {
                "iso": "US"
              },
              "organization": {
                "orgName": "Internet2"
              },
              "cone": {
                "numberAsns": 1727
              }
            }
          }
        },
        {
          "node": {
            "relationship": "provider",
            "numberPaths": 954,
            "asn1": {
              "asn": "24490",
              "asnName": "TEIN2-SG-AP",
              "rank": 525,
              "country": {
                "iso": "CN"
              },
              "organization": {
                "orgName": "Trans-Eurasia Information Network (TEIN2) - SG"
              },
              "cone": {
                "numberAsns": 92
              }
            }
          }
        },
        {
          "node": {
            "relationship": "peer",
            "numberPaths": 645,
            "asn1": {
              "asn": "293",
              "asnName": "ESNET",
              "rank": 966,
              "country": {
                "iso": "US"
              },
              "organization": {
                "orgName": "ESnet"
              },
              "cone": {
                "numberAsns": 41
              }
            }
          }
        },
        {
          "node": {
            "relationship": "peer",
            "numberPaths": 457,
            "asn1": {
              "asn": "2907",
              "asnName": "SINET-AS",
              "rank": 449,
              "country": {
                "iso": "JP"
              },
              "organization": {
                "orgName": "Research Organization of Information and Systems, National Institute of Informatics"
              },
              "cone": {
                "numberAsns": 108
              }
            }
          }
        },
        {
          "node": {
            "relationship": "customer",
            "numberPaths": 2867,
            "asn1": {
              "asn": "680",
              "asnName": "DFN",
              "rank": 1024,
              "country": {
                "iso": "DE"
              },
              "organization": {
                "orgName": "Verein zur Foerderung eines Deutschen Forschungsnetzes e.V."
              },
              "cone": {
                "numberAsns": 38
              }
            }
          }
        },
        {
          "node": {
            "relationship": "customer",
            "numberPaths": 2690,
            "asn1": {
              "asn": "559",
              "asnName": "Switch",
              "rank": 3436,
              "country": {
                "iso": "CH"
              },
              "organization": {
                "orgName": "SWITCH"
              },
              "cone": {
                "numberAsns": 7
              }
            }
          }
        },
        {
          "node": {
            "relationship": "customer",
            "numberPaths": 1729,
            "asn1": {
              "asn": "1853",
              "asnName": "ACOnet",
              "rank": 509,
              "country": {
                "iso": "AT"
              },
              "organization": {
                "orgName": "ACONET"
              },
              "cone": {
                "numberAsns": 94
              }
            }
          }
        }
      ]
    }
  }
}

export const RIPESTAT = {
  "status": "ok",
  "data": {
    "resource": "20965",
    "neighbours": [
      {
        "asn": 11537,
        "type": "left",
        "power": 512,
        "v4_peers": 2786,
        "v6_peers": 245
      },
      {
        "asn": 1853,
        "type": "left",
        "power": 1204,
        "v4_peers": 8230,
        "v6_peers": 711
      },
      {
        "asn": 24490,
        "type": "left",
        "power": 532,
        "v4_peers": 2896,
        "v6_peers": 158
      },
      {
        "asn": 2907,
        "type": "left",
        "power": 184,
        "v4_peers": 956,
        "v6_peers": 63
      },
      {
        "asn": 513,
        "type": "uncertain",
        "power": 5719,
        "v4_peers": 8630,
        "v6_peers": 5664
      }
    ]
  }
}

export const CAIDA_SECOND = {
  "data": {
    "l680": {
      "edges": [
        {
          "node": {
            "relationship": "customer",
            "numberPaths": 656,
            "asn1": {
              "asn": "12816",
              "asnName": "MWN-AS",
              "rank": 8083,
              "cone": {
                "numberAsns": 2
              },
              "organization": {
                "orgName": "Leibniz-Rechenzentrum"
              },
              "country": {
                "iso": "DE"
              }
            }
          }
        },
        {
          "node": {
            "relationship": "customer",
            "numberPaths": 363,
            "asn1": {
              "asn": "199578",
              "asnName": "UNIKL",
              "rank": 8370,
              "cone": {
                "numberAsns": 2
              },
              "organization": {
                "orgName": "Rheinland-Pfaelzische Technische Universitaet Kaiserslautern-Landau"
              },
              "country": {
                "iso": "DE"
              }
            }
          }
        },
        {
          "node": {
            "relationship": "customer",
            "numberPaths": 344,
            "asn1": {
              "asn": "5501",
              "asnName": "Fraunhofer-Cluster-BW",
              "rank": 13451,
              "cone": {
                "numberAsns": 1
              },
              "organization": {
                "orgName": "Fraunhofer-Gesellschaft zur Foerderung der angewandten Forschung e.V."
              },
              "country": {
                "iso": "DE"
              }
            }
          }
        }
      ]
    },
    "a513": {
      "asn": "513",
      "asnName": "CERN",
      "rank": 3433,
      "cone": {
        "numberAsns": 7
      },
      "organization": {
        "orgName": "CERN - European Organization for Nuclear Research"
      },
      "country": {
        "iso": "CH"
      }
    }
  }
}
