import React, {useState, useEffect, use} from 'react'
import { useDataQuery, useDataEngine } from '@dhis2/app-runtime'
import i18n from '@dhis2/d2-i18n'
import {
    Card,
    Button,
    InputField,
    Table,
    TableHead,
    TableBody,
    TableRow,
    TableCell,
    TableCellHead,
    CircularLoader,
    NoticeBox,
    Divider,
    TabBar,
    Tab,
    SingleSelect,
    SingleSelectOption
} from '@dhis2/ui'
import styles from './App.module.css'
import * as serviceWorkerRegistration from './service-worker-registration'

// Translations
i18n.addResources('en', 'default', {
    // App Title
    'Child Health Tracker': 'Child Health Tracker',
    'Search': 'Search Child',

    // Language
    'Language': 'Language',
    'English': 'English',
    'Dhivehi': 'Dhivehi'
})

i18n.addResources('dv', 'default', {
    // App Title
    'Child Health Tracker': 'ކުދިންގެ ސިއްހީ ރެކޯޑް',
    'Search': 'ހޯދުން',

    // Language
    'Language': 'ބަސް',
    'English': 'އިނގިރޭސި',
    'Dhivehi': 'ދިވެހި'
})

if (typeof window !== 'undefined') {
  serviceWorkerRegistration.register();
}

const ChildTrackerApp = () => {

    const [nationalId, setNationalId] = useState('')
    const [searchTriggered, setSearchTriggered] = useState(false)
    const [activeTab, setActiveTab] = useState('demographics')
    const [labResults, setLabResults] = useState([])
    const [labLoading, setLabLoading] = useState(false)
    const [labError, setLabError] = useState(null)
    const [labSystemAvailable, setLabSystemAvailable] = useState(true)
    const [labPagination, setLabPagination] = useState(null)
    const [currentLabPage, setCurrentLabPage] = useState(1)
    const [currentLocale, setCurrentLocale] = useState(i18n.language || 'en')

    const engine = useDataEngine();

    const changeLanguage = (locale) => {
        i18n.changeLanguage(locale)
        setCurrentLocale(locale)
    }

    // Datastore
    const datastoreQuery = {
        mappings: {
            resource: 'dataStore/childTracker/config'
        }
    }

    const {data: datastoreData} = useDataQuery(datastoreQuery, {
        lazy: false
    })

    const attributeMappings = datastoreData?.mappings?.trackedEntityInstanceAttributes || {}
    const dataElementMappings = datastoreData?.mappings?.dataElements || {}
    const generalConfig = datastoreData?.mappings?.config || {}

    const nationalIdAttribute = attributeMappings.nationalId

    // Search child by National ID from TEI
    const childQuery = {
        trackedEntity: {
            resource: 'trackedEntityInstances',
            params: ({nationalIdAttr, nationalIdValue, program}) => ({
                program: program,
                ouMode: 'ALL',
                filter: `${nationalIdAttr}:EQ:${nationalIdValue}`,
                fields: 'trackedEntityInstance,attributes[attribute,value],enrollments[*]'
            })
        }
    }

    const {loading: childLoading, error: childError, data: childQueryData, refetch: refetchChild } = useDataQuery(
        childQuery,
        {
            lazy: true,
            variables: {
                nationalIdAttr: nationalIdAttribute,
                nationalIdValue: nationalId,
                program: generalConfig?.programId
            },
            onComplete: (data) => {
                // If matching child found, fetch lab results
                if(data?.trackedEntity?.trackedEntityInstances?.length > 0) {
                    fetchLabResults(nationalId)
                }
            }
        }
    )

    // fetch visit information
    const childData = childQueryData?.trackedEntity?.trackedEntityInstances?.[0]
    const enrollmentId = childData?.enrollments?.[0]?.enrollment

    const eventsQuery = {
        events: {
            resource: 'events',
            params: {
                enrollment: enrollmentId,
                programStage: generalConfig?.programStageId,
                field: 'event,eventDate,dataValues[dataElement,value]',
                order: 'eventDate:desc'
            }
        }
    }

    const { loading: eventsLoading, data: eventsData, refetch: refetchEvents } = useDataQuery (
        eventsQuery,
        {
            lazy: true
        }
    )

    useEffect(() => {
        if (enrollmentId && generalConfig.programStageId) {
            refetchEvents({ enrollment: enrollmentId})
        }
    }, [enrollmentId, generalConfig.programStageId])

    // process visit data
    const visitData = eventsData?.events?.events?.map(event => {
        const dataValues = event.dataValues || []
        const getValue = (dataElementId) => {
            if (!dataElementId) return '-'
            const dv = dataValues.find(d => d.dataElement === dataElementId)
            return dv?.value || '-'
        }

        return {
            date: event.eventDate,
            height: getValue(dataElementMappings.height),
            weight: getValue(dataElementMappings.weight),
            headCircumference: getValue(dataElementMappings.headCircumference)
        }
    }) || []

    // Fetch lab results from the DHIS2 Route
    const fetchLabResults = async (natId, page = 1) => {
        setLabLoading(true)
        setLabError(null)
        setLabSystemAvailable(true)

        try {
            const response = await engine.query({
                labResults: {
                    resource: `routes/lab-get-list/run`,
                    params: {
                        identity_number: natId,
                        page: page
                    }
                }
            })

            // Handle pagination when successful response
            if (response?.labResults?.data) {
                setLabResults(response.labResults.data)
                setLabPagination({
                    currentPage: response.labResults.current_page,
                    lastPage: response.labResults.last_page,
                    total: response.labResults.total,
                    perPage: response.labResults.per_page,
                    from: response.labResults.from,
                    to: response.labResults.to
                })
            } else {
                setLabResults([])
                setLabPagination(null)
            }
        } catch (err) {

            // Parse error
            let errorMessage = 'An unknown error occured while fetching lab resutls'

            if (err.details?.response) {
                const errorData = err.details.response

                if (errorData.message) {
                    try {
                        const nestedError = JSON.parse(errorData.message.match(/\{.*\}/)?.[0] || '{}')
                        errorMessage = nestedError.message || errorData.message
                    } catch {
                        errorMessage = errorData.message
                    }
                }
            } else if (err.message) {
                errorMessage = err.message
            }

            if (err.httpStatusCode === 404 || err.message?.includes('404')) {
                setLabSystemAvailable(flase);
            }

            setLabError(errorMessage)
            setLabResults([])
            setLabPagination(null)
        } finally {
            setLabLoading(false)
        }
    }

    // Handle Pagination
    const handleLabPageChange = (page) => {
        setCurrentLabPage(page);
        const identityNumber = childData?.attributes?.find(
            a => a.attribute === nationalIdAttribute
        )?.value || nationalId
        fetchLabResults(identityNumber, page)
    }

    const handleSearch = () => {
        if (nationalId.trim() && nationalIdAttribute) {
            setSearchTriggered(true)
            setLabResults([]);
            setLabError(null)
            refetchChild({
                nationalIdAttr: nationalIdAttribute,
                nationalIdValue: nationalId,
                program: generalConfig.programId
            })
        } else if (!nationalIdAttribute) {
            alert('Configuration Error')
        }
    }

    const handleReset = () => {
        setNationalId('')
        setSearchTriggered(false)
        setActiveTab('demographics')
        setLabResults([])
        setLabError(null)
        setLabSystemAvailable(true)
        setLabPagination(null)
        setCurrentLabPage(1)
    }

    const loading = childLoading || eventsLoading
    const error = childError

    return (
        <div 
            style={{padding: '24px', maxWidth: '1200px', margin: '0 auto'}}
            className={currentLocale === 'dv' ? styles['dv-font-global'] : ''}
        >
            {/* Header & Language Switcher */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px'}}>
                <div 
                    style={{margin: 0, color: '#212934'}} 
                >
                    { i18n.t('Child Health Tracker') }
                </div>
                <div style={{width: '200px'}}>
                    <SingleSelect
                        selected={currentLocale}
                        onChange={({selected}) => changeLanguage(selected)}
                        placeholder='Lanaguge'
                    >
                        <SingleSelectOption label={i18n.t('English')} value="en"/>
                        <SingleSelectOption label={i18n.t('Dhivehi')} value="dv"/>
                    </SingleSelect>
                </div>
            </div>

            {/* Search for TEI */}
            <Card style={{marginBottom: '24px'}}>
                <div style={{padding: '16px'}}>
                    <h3 style={{marginTop: 0, marginBottom: '16px'}}> {i18n.t('Search')} </h3>
                    <div style={{display: 'flex', gap: '12px', alignItems: 'flex-start'}}>
                        <div style={{flex: 1}}>
                            <InputField
                                label='National Identity Number'
                                value={nationalId}
                                onChange={({value}) => setNationalId(value)}
                                placeholder='Enter National ID Number'
                                disabled={loading}
                            />
                        </div>
                        <div style={{display: 'flex', gap: '8px', paddingTop: '24px'}}>
                            <Button primary onClick={handleSearch} disabled={!nationalId.trim() || loading}>
                                Search
                            </Button>
                            { searchTriggered && (
                                <Button onClick={handleReset} disabled={loading}>
                                    Reset
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            </Card>

            {/* Loading State */}
            { loading && (
                <div style={{display: 'flex', justifyContent: 'center', padding: '48px'}}>
                    <CircularLoader/>
                </div>
            )}

            {/* Error State */}
            { error && !loading && (
                <NoticeBox error title='Error loading child data'>
                    {error.message || 'An error occured while fetching child data'}
                </NoticeBox>
            )}

            {/* No Results */}
            { searchTriggered && !loading && !error && !childData && (
                <NoticeBox warning title='No child found'>
                    No child record found for the national id: {nationalId}  
                </NoticeBox>
            )}

            {/* Results Section */}
            { searchTriggered && !loading && !error && childData && (
                <div>
                    <TabBar>
                        <Tab 
                            selected={activeTab === 'demographics'} 
                            onClick={() => setActiveTab('demographics')}
                        > 
                            Demographics 
                        </Tab>
                        <Tab 
                            selected={activeTab === 'visits'} 
                            onClick={() => setActiveTab('visits')}
                        > 
                            Visit History { visitData.length > 0 && `(${visitData.length})`}
                        </Tab>
                        <Tab 
                            selected={activeTab === 'labs'} 
                            onClick={() => setActiveTab('labs')}
                        > 
                            Lab Tests { labResults.length > 0 && `(${labResults.length})`}
                        </Tab>
                    </TabBar>

                    <Divider/>

                    {/* Demographic Tab */}
                    {activeTab === 'demographics' && (
                        <Card style={{marginTop: '16px'}}>
                            <div style={{padding: '16px'}}>
                                <h3 style={{ marginTop: 0, marginBottom: '16px'}}> Child Demographics </h3>

                                {(() => {
                                    // Helper function to get the attribute value
                                    const getAttributeValue = (attributeId) => {
                                        const attr = childData?.attributes?.find(a => a.attribute === attributeId)
                                        return attr?.value || '-'
                                    }

                                    // Map demographic fields based on the datastore configs
                                    const demographics = {
                                        nationalId: nationalId,
                                        firstName: getAttributeValue(attributeMappings.firstName),
                                        lastName: getAttributeValue(attributeMappings.lastName),
                                        dateOfBirth: getAttributeValue(attributeMappings.dateOfBirth),
                                        gender: getAttributeValue(attributeMappings.gender),
                                    }

                                    return (
                                        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px'}}>
                                            <InfoField label='National ID' value={demographics.nationalId} />
                                            <InfoField label='First Name' value={demographics.firstName} />
                                            <InfoField label='Last Name' value={demographics.lastName} />
                                            <InfoField label='Date Of Birth' value={demographics.dateOfBirth} />
                                            <InfoField label='Gender' value={demographics.gender} />
                                        </div>
                                    )
                                })()}                                
                            </div>
                        </Card>
                    )}

                    {/* Visit Tab */}
                    { activeTab === 'visits' && (
                        <Card style={{marginTop: '16px'}}>
                            <div style={{padding: '16px'}}>
                                <h3 style={{ marginTop: 0, marginBottom: '16px'}}> 
                                    Visit History 
                                </h3>

                                { visitData.length === 0 ? (
                                    <NoticeBox>No visits recorded for this child</NoticeBox>
                                ) : (
                                    <Table>
                                        <TableHead>
                                            <TableRow>
                                                <TableCellHead> Visit Date </TableCellHead>
                                                <TableCellHead> Height (cm) </TableCellHead>
                                                <TableCellHead> Weight (kg) </TableCellHead>
                                                <TableCellHead> Head Circumference (cm) </TableCellHead>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            { visitData.map((visit, index) => (
                                                <TableRow>
                                                    <TableCell> 
                                                        {
                                                            (() => {
                                                                const date = new Date(visit.date)
                                                                const day = String(date.getDate()).padStart(2, '0')
                                                                const month = date.toLocaleDateString('en-US', {month: 'short'})
                                                                const year = date.getFullYear()

                                                                return `${day}-${month}-${year}`
                                                            })()
                                                        }
                                                    </TableCell>
                                                    <TableCell> {visit.height} </TableCell>
                                                    <TableCell> {visit.weight} </TableCell>
                                                    <TableCell> {visit.headCircumference} </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </div>
                        </Card>
                    )}

                    {/* Lab Tab */}
                    { activeTab === 'labs' && (
                        <Card style={{marginTop: '16px'}}>
                            <div style={{padding: '16px'}}>
                                <h3 style={{ marginTop: 0, marginBottom: '16px'}}> Lab Results </h3>

                                { labLoading ? (
                                    <div style={{display: 'flex', justifyContent: 'center', padding: '24px'}}>
                                        <CircularLoader small/>
                                    </div>
                                ) : labError ? (
                                    <NoticeBox 
                                        warning 
                                        title={
                                            labSystemAvailable ? 'Error loading lab results' : 'Lab system unavailable'
                                        }
                                    >
                                        {labError}
                                    </NoticeBox>
                                ) : labResults.length === 0 ? (
                                    <NoticeBox> No lab results found for this child</NoticeBox>
                                ) : (
                                    <>
                                    <Table>
                                        <TableHead>
                                            <TableRow>
                                                <TableCellHead> # </TableCellHead>
                                                <TableCellHead> Visit ID </TableCellHead>
                                                <TableCellHead> Collection Date </TableCellHead>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            { labResults.map((result, index) => (
                                                <TableRow key={index}>
                                                    <TableCell> {result.rn} </TableCell>
                                                    <TableCell> {result.visit_id || '-'} </TableCell>
                                                    <TableCell> 
                                                        {
                                                            result.collected_date ? new Date(result.collected_date).toLocaleDateString() : '-'
                                                        }
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>

                                    { labPagination && labPagination.lastPage > 1 && (
                                        <div
                                            style={{
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                marginTop: '16px',
                                                padding: '12px',
                                                backgroundColor: '#f5f5f5',
                                                borderRadius: '4px'
                                            }}
                                        >
                                            <div style={{fontSize: '14px', color: '#6c7680'}}>
                                                {
                                                    `Showing ${labPagination.from} 
                                                    to ${labPagination.to} 
                                                    of ${labPagination.total} Results`
                                                }
                                            </div>
                                            <div style={{display: 'flex', gap: '8px'}}>
                                                <Button 
                                                    small 
                                                    disabled={labPagination.currentPage === 1}
                                                    onClick={() => handleLabPageChange(labPagination.currentPage - 1)}
                                                > Previous </Button>

                                                <Button
                                                    small
                                                    disabled={labPagination.currentPage === labPagination.lastPage}
                                                    onClick={() => handleLabPageChange(labPagination.currentPage + 1)}
                                                > Next </Button>
                                            </div>
                                        </div>
                                    ) }
                                    </>
                                )}
                            </div>
                        </Card>
                    )}
                </div>
            )}
        </div>
    )
}

const InfoField = ({label, value}) => (
    <div style={{marginBottom: '8px'}}>
        <div 
            style={{
                fontSize: '12px', 
                color: '#6c7680', 
                marginBottom: '4px', 
                fontWeight: 500
            }}
        >
            {label}
        </div>
        <div style={{fontSize: '14px', color: '#212934'}}>
            {value || '-'}
        </div>
    </div>
)

export default ChildTrackerApp